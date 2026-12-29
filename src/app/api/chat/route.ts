import { NextResponse } from 'next/server';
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
  let body: ChatPayload;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
  }

  const { provider, modelId, modelName, systemPrompt = '', messages = [], apiKey, conversationId, conversationTitle } = body;
  if (!provider || !modelId || !Array.isArray(messages) || messages.length === 0) {
    return NextResponse.json({ error: 'Missing required fields (provider, modelId, messages)' }, { status: 400 });
  }

  const start = Date.now();
  let reply = '';

  try {
    if (provider === 'google') {
      const key = (apiKey || process.env.GOOGLE_AI_STUDIO_API_KEY || '').trim();
      if (!key) {
        return NextResponse.json(
          { error: 'Missing Google AI Studio API key. Add GOOGLE_AI_STUDIO_API_KEY in Vercel or enter it in Settings.' },
          { status: 401 }
        );
      }

      const contents = messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content || ' ' }],
      }));

      const payload: Record<string, unknown> = { contents };
      if (systemPrompt.trim()) {
        payload.systemInstruction = { parts: [{ text: systemPrompt.trim() }] };
      }
      // Note: Do not send deprecated temperature/top_p/top_k for Gemini 3.5+ / Helium

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );

      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        const msg = errJson?.error?.message || `Google AI Studio returned HTTP ${res.status}`;
        return NextResponse.json({ error: msg }, { status: res.status });
      }

      const data = await res.json();
      const parts = data?.candidates?.[0]?.content?.parts || [];
      reply = parts
        .filter((p: { text?: string; thought?: boolean }) => typeof p.text === 'string' && !p.thought)
        .map((p: { text: string }) => p.text)
        .join('');
    } else {
      const key = (apiKey || process.env.OPENROUTER_API_KEY || '').trim();
      if (!key) {
        return NextResponse.json(
          { error: 'Missing OpenRouter API key. Add OPENROUTER_API_KEY in Vercel or enter it in Settings.' },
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
        body: JSON.stringify({ model: modelId, messages: formatted }),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        const msg = errJson?.error?.message || `OpenRouter returned HTTP ${res.status}`;
        return NextResponse.json({ error: msg }, { status: res.status });
      }

      const data = await res.json();
      reply = data?.choices?.[0]?.message?.content || '';
    }
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Upstream provider error' },
      { status: 502 }
    );
  }

  const latency = Number(((Date.now() - start) / 1000).toFixed(2));

  // Persist turn to Neon PostgreSQL if configured
  if (hasDatabase() && conversationId) {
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
