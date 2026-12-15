import { connection } from 'next/server';
import { logError } from '@/server/log-error';
import { handleChapaReturn } from '@/server/payments/return';

// GET or POST /api/payments/chapa/callback/<our reference>: Chapa's
// callback_url. Chapa's docs don't say what it sends here, so the request's
// body and query are ignored: the only thing it does is ask Chapa's verify
// endpoint about this payment (the same as the return page, without a redirect).

async function callback(params: Promise<{ reference: string }>): Promise<Response> {
  await connection();
  const { reference } = await params;
  try {
    await handleChapaReturn({ reference }, { source: 'callback' });
  } catch (error) {
    logError('chapa callback', error);
    return new Response('failed', { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
  return new Response('ok', { status: 200, headers: { 'Cache-Control': 'no-store' } });
}

export async function GET(_request: Request, { params }: RouteContext<'/api/payments/chapa/callback/[reference]'>): Promise<Response> {
  return callback(params);
}

export async function POST(_request: Request, { params }: RouteContext<'/api/payments/chapa/callback/[reference]'>): Promise<Response> {
  return callback(params);
}
