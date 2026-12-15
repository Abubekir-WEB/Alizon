import { sql } from 'drizzle-orm';
import { connection } from 'next/server';
import { getDb } from '@/db/client';
import { requestIdOf } from '@/server/log';
import { logError } from '@/server/log-error';

// GET /api/health (Milestone 6): for an uptime monitor. Says whether the
// database answers within 3 seconds and which version is running (the first
// 7 characters of the deployed commit, or "dev"). No setting names, no error
// text. Each call wakes a sleeping Neon database: poll every 5 minutes or less often.

const DB_TIMEOUT_MS = 3000;

export async function GET(request: Request): Promise<Response> {
  await connection();
  const version = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || 'dev';
  let db: 'ok' | 'down' = 'ok';
  try {
    await Promise.race([
      getDb().execute(sql`select 1`),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), DB_TIMEOUT_MS)),
    ]);
  } catch (error) {
    db = 'down';
    logError('health check', error, requestIdOf(request.headers));
  }
  return Response.json(
    { status: db === 'ok' ? 'ok' : 'degraded', db, version },
    { status: db === 'ok' ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  );
}
