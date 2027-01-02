import {sameOrigin} from '@/lib/accounts/origin';
import { NextResponse } from 'next/server';
import { workspaceAuthorized, workspaceIsPrivate } from '@/lib/workspace-auth';
import { DEFAULT_MODELS } from '@/lib/models';
import { ensureSchema, getSql, hasDatabase } from '@/lib/db';
import { getAccountProviderKey } from '@/lib/accounts/vault';
import {currentAccount} from '@/lib/accounts/auth';
import { resolveChatAccess, assertAccountScope } from '@/lib/intelligence/access';
import { ChatError, MAX_REQUEST_BYTES, MAX_DURATION_MS, CHAT_HEARTBEAT_MS, eventLine, readBounded, validateChat, type ChatRequest, type ChatEvent } from '@/lib/intelligence/protocol';
import {listPlugins} from '@/lib/plugins/store';
import {status as connectorStatus} from '@/lib/connectors/store';
import {readExternal} from '@/lib/external-plugins/store';
import type {ToolInventory} from '@/lib/intelligence/native-tools';
import { runCompletion, type Completion } from '@/lib/intelligence/providers';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;
const googleModels = new Set(DEFAULT_MODELS.filter(m => m.provider === 'google').map(m => m.id));

function publicError(error: unknown): ChatError {
  return error instanceof ChatError ? error : new ChatError(502, 'Request failed. Try again later.');
}
function errorResponse(error: unknown) {
  const cause = publicError(error);
  return NextResponse.json({ error: cause.message, ...(cause.modelExit?{modelExit:cause.modelExit}:{}) }, { status: cause.status, headers: { 'Cache-Control': 'no-store' } });
}

/** Legacy Neon data belongs only to the original private owner. No visitor or future account shares it. */
async function saveCompletedTurn(request: ChatRequest, result: Completion, latency: number): Promise<boolean> {
  if (!request.conversationId) return false;
  const conversationId = request.conversationId;
  try {
    await ensureSchema();
    const sql = getSql();
    const title = (request.conversationTitle || request.messages.at(-1)?.content || 'New Task').slice(0,80);
    const lastUser = request.messages[request.messages.length - 1];
    const userId = 'u_' + crypto.randomUUID(), assistantId = 'a_' + crypto.randomUUID();
    await sql.transaction([
      sql`
        INSERT INTO conversations (id, title, model_id, system_prompt, updated_at)
        VALUES (${conversationId}, ${title}, ${request.modelId}, ${request.systemPrompt || ''}, NOW())
        ON CONFLICT (id) DO UPDATE SET model_id = EXCLUDED.model_id, system_prompt = EXCLUDED.system_prompt, updated_at = NOW()
      `,
      sql`INSERT INTO messages (id, conversation_id, role, content)
        VALUES (${userId}, ${conversationId}, 'user', ${lastUser.content})`,
      sql`INSERT INTO messages (id, conversation_id, role, content, provider, model_id, model_name, latency_s, created_at)
        VALUES (${assistantId}, ${conversationId}, 'assistant', ${result.reply}, ${result.provider}, ${result.modelId}, ${result.modelId}, ${latency}, NOW() + interval '1 microsecond')`
    ]);
    return true;
  } catch {
    console.error('Neon persistence error: completed turn not saved.');
    return false;
  }
}

export async function POST(req: Request) {
  const owner = await workspaceAuthorized(req);
  const privateWorkspace = workspaceIsPrivate();
  if (privateWorkspace && !owner) return errorResponse(new ChatError(401, 'Private workspace sign-in required.'));
  // Same-origin calls only; credentialless backend clients may omit Origin.
  const origin = req.headers.get('origin');
  if (!sameOrigin(req)) return errorResponse(new ChatError(403, 'Cross-origin chat requests are not allowed.'));
  let request: ChatRequest;
  let access;
  let inventory:ToolInventory|undefined;
  try {
    if (Number(req.headers.get('content-length') || 0) > MAX_REQUEST_BYTES) throw new ChatError(413, 'Request too large.');
    let decoded: unknown;
    try {
      decoded = JSON.parse(await readBounded(req.body, MAX_REQUEST_BYTES));
    } catch (error) {
      if (error instanceof ChatError) throw error;
      throw new ChatError(400, 'Invalid JSON request body.');
    }
    request = validateChat(decoded, googleModels);
    if(request.accountId && !sameOrigin(req,true)) throw new ChatError(403,'Account requests require same-origin access.');
    await assertAccountScope(request.accountId,currentAccount);
    // Never accept a tool inventory, endpoints, permissions or plugin IDs from chat input.
    // Only verified signed-in account installs authorize local processing; external calls remain proposals.
    if(request.autoTools&&request.accountId&&request.provider==='openrouter'){
      const accountId=request.accountId;
      const [local,external,connected]=await Promise.allSettled([listPlugins(accountId),readExternal(accountId),connectorStatus(accountId)]);
      inventory={installed:local.status==='fulfilled'?local.value:[],servers:external.status==='fulfilled'?external.value.plugins.flatMap(p=>p.servers.map(s=>({pluginId:p.id,serverId:s.id,label:p.name}))):[],connectors:connected.status==='fulfilled'?connected.value.filter(c=>c!=='google-drive-save'):[]};
    }

    access = resolveChatAccess({
      owner:owner&&!request.accountId, privateWorkspace:privateWorkspace&&!request.accountId, provider: request.provider, suppliedKey: request.apiKey?.trim() || (request.accountId ? await getAccountProviderKey(request.provider,request.accountId) : undefined),
      ownerKey: request.provider === 'google' ? process.env.GOOGLE_AI_STUDIO_API_KEY : process.env.OPENROUTER_API_KEY,
      databaseConfigured: hasDatabase()&&!request.accountId,
    });
  } catch (error) {
    return errorResponse(error);
  }

  const started = Date.now();
  const abort = new AbortController();
  const deadline = AbortSignal.timeout(MAX_DURATION_MS);
  const signal = AbortSignal.any([req.signal, abort.signal, deadline]);
  const failure = (error:unknown) => deadline.aborted && !req.signal.aborted && !abort.signal.aborted
    ? new ChatError(504, 'Generation reached the hosting time limit. You can continue or retry the answer.')
    : publicError(error);
  const elapsed = () => Math.round((Date.now() - started) / 10) / 100;
  const complete = async (emit: (event: ChatEvent) => void) => {
    const result = await runCompletion(request, access.key, signal, emit, fetch, undefined, inventory);
    const latency = elapsed();
    const saved = access.canSave && request.conversationId && !signal.aborted && !result.clarification && !request.clarificationAnswers?.length
      ? await saveCompletedTurn(request, result, latency) : undefined;
    return { ...result, latency, ...(saved === undefined ? {} : { saved }) };
  };

  if (!request.stream) {
    try { return NextResponse.json(await complete(() => {}), { headers: { 'Cache-Control': 'no-store' } }); }
    catch (error) { return errorResponse(failure(error)); }
  }

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      void (async () => {
        const emit = (event: ChatEvent) => {
          if (!signal.aborted) controller.enqueue(encoder.encode(eventLine(event)));
        };
        // Keep the response active during provider reasoning or queue stalls.
        const heartbeat = setInterval(() => {
          try { emit({type:'heartbeat'}); } catch { abort.abort(); }
        }, CHAT_HEARTBEAT_MS);
        try {
          const result = await complete(emit);
          emit({ type: 'done', provider: result.provider, modelId: result.modelId, latency: result.latency,
            truncated: result.truncated, saved: result.saved, ...(result.clarification?{clarification:result.clarification}:{}) });
        } catch (error) {
          const cause = failure(error);
          // Deadline expiry still gets a terminal error if the browser remains connected.
          if (!req.signal.aborted && !abort.signal.aborted) {
            try { controller.enqueue(encoder.encode(eventLine({ type: 'error', status: cause.status, error: cause.message, ...(cause.modelExit?{modelExit:cause.modelExit}:{}) }))); } catch { /* disconnected */ }
          }
        } finally {
          clearInterval(heartbeat);
          try { controller.close(); } catch { /* disconnected */ }
        }
      })();
    },
    cancel() { abort.abort(); },
  });
  return new Response(body, { headers: {
    'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform',
    'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff',
  } });
}
