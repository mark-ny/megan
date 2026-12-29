import { NextResponse } from 'next/server';
import { workspaceAuthorized } from '@/lib/workspace-auth';

export const dynamic = 'force-dynamic';
import { ensureSchema, getSql, hasDatabase } from '@/lib/db';

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await workspaceAuthorized(req))) return NextResponse.json({ error: 'Private workspace sign-in required' }, { status: 401 });
  if (!hasDatabase()) {
    return NextResponse.json({ error: 'DATABASE_URL is not configured' }, { status: 503 });
  }
  try {
    const { id } = await context.params;
    await ensureSchema();
    const sql = getSql();
    const convRows = await sql`
      SELECT id, title, model_id AS "modelId", system_prompt AS "systemPrompt", updated_at AS "updatedAt"
      FROM conversations WHERE id = ${id} LIMIT 1
    `;
    if (convRows.length === 0) {
      return NextResponse.json({ error: 'Conversation not found' }, { status: 404 });
    }
    const messages = await sql`
      SELECT id, role, content, provider, model_id AS "modelId", model_name AS "modelName", latency_s AS "latency"
      FROM messages WHERE conversation_id = ${id}
      ORDER BY created_at ASC
    `;
    return NextResponse.json({ conversation: convRows[0], messages });
  } catch (err) {
    return NextResponse.json(
      { error: 'Failed to load conversation' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await workspaceAuthorized(req))) return NextResponse.json({ error: 'Private workspace sign-in required' }, { status: 401 });
  if (!hasDatabase()) {
    return NextResponse.json({ error: 'DATABASE_URL is not configured' }, { status: 503 });
  }
  try {
    const { id } = await context.params;
    await ensureSchema();
    const sql = getSql();
    await sql`DELETE FROM conversations WHERE id = ${id}`;
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: 'Failed to delete conversation' },
      { status: 500 }
    );
  }
}
