import { after, connection } from 'next/server';
import { logError } from '@/server/log-error';
import { handleChapaWebhook, WEBHOOK_MAX_BYTES } from '@/server/payments/webhook';

// POST /api/webhooks/chapa: Chapa's payment webhook. Authenticated with the
// x-chapa-signature header (src/server/payments/webhook.ts); answers 200 once
// the event is saved and asks Chapa about the payment after the response.
// The signature is over the exact bytes, so the body is read raw.

export async function POST(request: Request): Promise<Response> {
  await connection();
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > WEBHOOK_MAX_BYTES) return new Response('too large', { status: 413 });
  try {
    const result = await handleChapaWebhook({
      rawBody: new Uint8Array(await request.arrayBuffer()),
      signature: request.headers.get('x-chapa-signature'),
    });
    if (result.followUp) after(result.followUp);
    return new Response(result.outcome, { status: result.httpStatus, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    // Not 200: Chapa may deliver it again, and nothing was lost.
    logError('chapa webhook', error);
    return new Response('failed', { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
