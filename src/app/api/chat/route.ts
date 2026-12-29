import { NextResponse } from 'next/server';
import { workspaceAuthorized, workspaceIsPrivate } from '@/lib/workspace-auth';
import { DEFAULT_MODELS } from '@/lib/models';
import { ensureSchema, getSql, hasDatabase } from '@/lib/db';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface ChatPayload {
  conversationId?: string;
  conversationTitle?: string;
  provider: 'google' | 'openrouter';
  modelId: string;
  modelName?: string;
  systemPrompt?: string;
  messages: ChatMessage[];
  apiKey?: string;
}

export async function POST(req: Request) {
  const authorized = await workspaceAuthorized(req);
  if (workspaceIsPrivate() && !authorized) return NextResponse.json({ error: 'Private workspace sign-in required' }, { status: 401 });
  let body: ChatPayload;
  try {
    const raw = await req.text();
    if (raw.length > 160000) return NextResponse.json({ error: 'Request too large' }, { status: 413 });
    body = JSON.parse(raw);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Invalid body');
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
  }

  const { provider, modelId, modelName, systemPrompt = '', messages = [], apiKey, conversationId, conversationTitle } = body;
  const validModel = typeof modelId === 'string' && modelId.length <= 200 && (
    provider === 'google' ? DEFAULT_MODELS.some(m => m.provider === 'google' && m.id === modelId) :
    provider === 'openrouter' && (modelId === 'openrouter/free' || /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+:free$/.test(modelId))
  );
  if (!validModel || !Array.isArray(messages) || !messages.length || messages.length > 100 ||
      messages.some(m => !m || !['user','assistant'].includes(m.role) || typeof m.content !== 'string' || m.content.length > 30000) ||
      messages[messages.length - 1].role !== 'user' || typeof systemPrompt !== 'string' || systemPrompt.length > 12000 ||
      (apiKey !== undefined && (typeof apiKey !== 'string' || apiKey.length > 512)) ||
      (conversationId !== undefined && (typeof conversationId !== 'string' || conversationId.length > 100)) ||
      (conversationTitle !== undefined && typeof conversationTitle !== 'string') ||
      (modelName !== undefined && typeof modelName !== 'string')) {
    return NextResponse.json({ error: 'Invalid model or message payload' }, { status: 400 });
  }

  const start = Date.now();
  let reply = '';

  try {
    if (provider === 'google') {
      const key = (apiKey || (authorized ? process.env.GOOGLE_AI_STUDIO_API_KEY : '') || '').trim();
      if (!key) {
        return NextResponse.json(
          { error: 'Missing Google AI Studio API key. Connect your Google AI Studio key in Settings.' },
          { status: 401 }
        );
      }

      const contents = messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content || ' ' }],
      }));

      const payload: Record<string, unknown> = { contents, generationConfig: { maxOutputTokens: 4096 } };
      if (systemPrompt.trim()) {
        payload.systemInstruction = { parts: [{ text: systemPrompt.trim() }] };
      }
      // Note: Do not send deprecated temperature/top_p/top_k for Gemini 3.5+ / Helium

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          signal: AbortSignal.timeout(55000),
          body: JSON.stringify(payload),
        }
      );

      if (!res.ok) {
        const msg = `Google AI Studio returned HTTP ${res.status}`;
        return NextResponse.json({ error: msg }, { status: res.status });
      }

      const data = await res.json();
      const parts = data?.candidates?.[0]?.content?.parts || [];
      reply = parts
        .filter((p: { text?: string; thought?: boolean }) => typeof p.text === 'string' && !p.thought)
        .map((p: { text: string }) => p.text)
        .join('');
    } else {
      const key = (apiKey || (authorized ? process.env.OPENROUTER_API_KEY : '') || '').trim();
      if (!key) {
        return NextResponse.json(
          { error: 'Missing OpenRouter API key. Connect your OpenRouter key in Settings.' },
          { status: 401 }
        );
      }

      const formatted = [];
      if (systemPrompt.trim()) {
        formatted.push({ role: 'system', content: systemPrompt.trim() });
      }
      for (const m of messages) {
        formatted.push({ role: m.role, content: m.content });
      }

      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
          'X-Title': 'FreeStack AI (Megan)',
        },
        body: JSON.stringify({ model: modelId, messages: formatted, max_tokens: 4096 }),
        signal: AbortSignal.timeout(55000),
      });

      if (!res.ok) {
        const msg = `OpenRouter returned HTTP ${res.status}`;
        return NextResponse.json({ error: msg }, { status: res.status });
      }

      const data = await res.json();
      reply = data?.choices?.[0]?.message?.content || '';
    }
  } catch (err) {
    return NextResponse.json(
      { error: 'Upstream provider request failed' },
      { status: 502 }
    );
  }

  const latency = Number(((Date.now() - start) / 1000).toFixed(2));

  // Persist turn to Neon PostgreSQL if configured
  if (authorized && hasDatabase() && conversationId) {
    try {
      await ensureSchema();
      const sql = getSql();
      const lastUser = messages[messages.length - 1];
      const title = (conversationTitle || lastUser?.content || 'New Task').slice(0, 80);

      await sql`
        INSERT INTO conversations (id, title, model_id, system_prompt, updated_at)
        VALUES (${conversationId}, ${title}, ${modelId}, ${systemPrompt}, NOW())
        ON CONFLICT (id) DO UPDATE SET
          model_id = EXCLUDED.model_id,
          system_prompt = EXCLUDED.system_prompt,
          updated_at = NOW()
      `;

      const userMsgId = `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const asstMsgId = `a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

      await sql`
        INSERT INTO messages (id, conversation_id, role, content)
        VALUES (${userMsgId}, ${conversationId}, 'user', ${lastUser.content})
      `;
      await sql`
        INSERT INTO messages (id, conversation_id, role, content, provider, model_id, model_name, latency_s)
        VALUES (${asstMsgId}, ${conversationId}, 'assistant', ${reply}, ${provider}, ${modelId}, ${modelName || modelId}, ${latency})
      `;
    } catch (dbErr) {
      console.error('Neon persistence error:', dbErr);
    }
  }

  return NextResponse.json({
    reply: reply || '(No text returned by model)',
    latency,
    provider,
    modelId,
  });
}
