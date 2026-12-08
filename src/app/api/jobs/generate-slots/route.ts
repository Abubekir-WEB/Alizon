import { generateDeliverySlots } from '@/server/delivery';
import { runJob } from '../run-job';

// GET /api/jobs/generate-slots: makes the coming 14 days' delivery slots from
// the weekly templates (src/server/delivery.ts); slots made before stay as they
// are. Scheduled daily in vercel.json; needs `Authorization: Bearer <CRON_SECRET>`.
// Answers {"ok": true, "created": <count>}.

export async function GET(request: Request): Promise<Response> {
  return runJob(request, 'generate-slots', () => generateDeliverySlots({}));
}
