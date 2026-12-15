import { connection } from 'next/server';
import { logError } from '@/server/log-error';
import { handleChapaReturn } from '@/server/payments/return';

// GET /api/payments/chapa/return/<our reference>: Chapa's return_url. The
// customer lands here after the checkout page. This never marks anything
// paid from the visit itself: it asks Chapa's verify endpoint (the server
// side) and sends the customer to their order page with the answer as a
// code in the address. The order page reads the status from our database.

export async function GET(request: Request, { params }: RouteContext<'/api/payments/chapa/return/[reference]'>): Promise<Response> {
  await connection();
  const { reference } = await params;
  const origin = new URL(request.url).origin;
  let target: Awaited<ReturnType<typeof handleChapaReturn>> = null;
  try {
    target = await handleChapaReturn({ reference });
  } catch (error) {
    logError('chapa return', error);
  }
  const path = target ? `/${target.locale}/orders/${target.orderNumber}?pay=${target.code}` : '/';
  return new Response(null, { status: 303, headers: { Location: `${origin}${path}`, 'Cache-Control': 'no-store' } });
}
