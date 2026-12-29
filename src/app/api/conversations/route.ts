import { NextResponse } from 'next/server';
import { workspaceAuthorized } from '@/lib/workspace-auth';

export const dynamic = 'force-dynamic';
import { ensureSchema, getSql, hasDatabase } from '@/lib/db';

export async function GET(req: Request) {
  if (!(await workspaceAuthorized(req))) return NextResponse.json({ conversations: [], databaseConfigured: false });
  if (!hasDatabase()) {
    return NextResponse.json({ conversations: [], databaseConfigured: false });
  }
  try {
    await ensureSchema();
    const sql = getSql();
    const rows = await sql`
      SELECT c.id, c.title, c.model_id AS "modelId", c.system_prompt AS "systemPrompt",
             c.updated_at AS "updatedAt",
             COUNT(m.id)::int AS "messageCount"
      FROM conversations c
      LEFT JOIN messages m ON m.conversation_id = c.id
      GROUP BY c.id
      ORDER BY c.updated_at DESC
      LIMIT 50
    `;
    return NextResponse.json({ conversations: rows, databaseConfigured: true });
  } catch (err) {
    return NextResponse.json(
      { error: 'Failed to load conversations' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  if (!(await workspaceAuthorized(req))) return NextResponse.json({ error: 'Private workspace sign-in required' }, { status: 401 });
  if (!hasDatabase()) {
    return NextResponse.json({ error: 'DATABASE_URL is not configured' }, { status: 503 });
  }
  try {
    await ensureSchema();
    const body = await req.json();
    const id = String(body.id || `c_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
    const title = String(body.title || 'New Task').slice(0, 120);
    const modelId = String(body.modelId || 'gemini-helium');
    const systemPrompt = String(body.systemPrompt || '');

    const sql = getSql();
    await sql`
      INSERT INTO conversations (id, title, model_id, system_prompt)
      VALUES (${id}, ${title}, ${modelId}, ${systemPrompt})
      ON CONFLICT (id) DO UPDATE SET
        title = EXCLUDED.title,
        model_id = EXCLUDED.model_id,
        system_prompt = EXCLUDED.system_prompt,
        updated_at = NOW()
    `;
    return NextResponse.json({ id, title, modelId, systemPrompt });
  } catch (err) {
    return NextResponse.json(
      { error: 'Failed to create conversation' },
      { status: 500 }
    );
  }
}
