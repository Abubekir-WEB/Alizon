import { verifyWaitingPayments } from '@/server/payments/sweep';
import { runJob } from '../run-job';

// GET /api/jobs/verify-payments: asks Chapa about online payments that are
// still waiting (their webhook and the customer's return both missed), see
// src/server/payments/sweep.ts. Scheduled in vercel.json; needs
// `Authorization: Bearer <CRON_SECRET>`. Answers {"ok": true, "checked": n, ...}.

export async function GET(request: Request): Promise<Response> {
  return runJob(request, 'verify-payments', () => verifyWaitingPayments({}));
}
