import { createHash, timingSafeEqual } from 'node:crypto';
import { connection } from 'next/server';
import { log, requestIdOf } from '@/server/log';
import { logError } from '@/server/log-error';
import { cronSecret } from '@/server/settings';

// Shared by the scheduled jobs' route handlers (src/app/api/jobs/*/route.ts).
// Vercel Cron calls them with GET and `Authorization: Bearer <CRON_SECRET>`
// (vercel.json); any other scheduler can do the same. Vercel may call a job
// twice or skip a run, so every job is safe to run again.

/** True when `authorization` is "Bearer " + CRON_SECRET; compared in constant time. */
function hasJobSecret(authorization: string | null): boolean {
  // Hashes have the same length whatever was sent, so the comparison can't tell how long the secret is.
  const expected = createHash('sha256').update(`Bearer ${cronSecret()}`).digest();
  const given = createHash('sha256')
    .update(authorization ?? '')
    .digest();
  return timingSafeEqual(expected, given);
}

function answer(body: object, status: number): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

/** Runs `work` for an authorized request and answers with its counts as JSON. */
export async function runJob(request: Request, name: string, work: () => Promise<object>): Promise<Response> {
  // Only for a real request: the build prerenders GET handlers (Cache
  // Components) and stops here, so no job runs and nothing below is caught.
  await connection();
  const requestId = requestIdOf(request.headers);
  try {
    if (!hasJobSecret(request.headers.get('authorization'))) return answer({ error: 'unauthorized' }, 401);
  } catch (error) {
    // CRON_SECRET is missing or too short (the message never contains it).
    logError(`job ${name}`, error, requestId);
    return answer({ error: 'not_configured' }, 500);
  }
  try {
    const counts = await work();
    log('info', `job ${name}`, counts as Record<string, number>, requestId);
    return answer({ ok: true, ...counts }, 200);
  } catch (error) {
    logError(`job ${name}`, error, requestId);
    return answer({ error: 'failed' }, 500);
  }
}
