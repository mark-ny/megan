import { NextResponse } from 'next/server';
import { ensureSchema, getSql, hasDatabase } from '@/lib/db';

export async function GET() {
  const dbConfigured = hasDatabase();
  let dbConnected = false;
  let dbError: string | null = null;

  if (dbConfigured) {
    try {
      await ensureSchema();
      const sql = getSql();
      await sql`SELECT 1`;
      dbConnected = true;
    } catch (err) {
      dbError = err instanceof Error ? err.message : 'Database connection failed';
    }
  }

  return NextResponse.json({
    ok: true,
    database: { configured: dbConfigured, connected: dbConnected, error: dbError },
    serverKeys: {
      openrouter: Boolean(process.env.OPENROUTER_API_KEY),
      google: Boolean(process.env.GOOGLE_AI_STUDIO_API_KEY),
    },
  });
}
