import { NextResponse } from 'next/server';
import { workspaceAuthorized } from '@/lib/workspace-auth';

export const dynamic = 'force-dynamic';
import { ensureSchema, getSql, hasDatabase } from '@/lib/db';

export async function GET(req: Request) {
  const authorized = await workspaceAuthorized(req);
  const dbConfigured = authorized && hasDatabase();
  let dbConnected = false;
  let dbError: string | null = null;

  if (dbConfigured) {
    try {
      await ensureSchema();
      const sql = getSql();
      await sql`SELECT 1`;
      dbConnected = true;
    } catch (err) {
      dbError = 'Database connection failed';
    }
  }

  return NextResponse.json({
    ok: true,
    workspaceMode: authorized ? 'owner' : 'byok',
    database: { configured: dbConfigured, connected: dbConnected, error: dbError },
    serverKeys: {
      openrouter: authorized && Boolean(process.env.OPENROUTER_API_KEY),
      google: authorized && Boolean(process.env.GOOGLE_AI_STUDIO_API_KEY),
    },
  }, { headers: {'Cache-Control':'private, no-store','Vary':'Authorization','X-Content-Type-Options':'nosniff'} });
}
