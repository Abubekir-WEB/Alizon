// A stand-in for Chapa for the end-to-end tests: just enough of its API
// (start a hosted checkout, verify a payment), a checkout page where a test
// "pays" or goes back unpaid, and control addresses for the tests (change what
// verify answers, send a webhook). It runs inside the test server process
// (e2e/serve-test-build.mts), so it stops with it. No imports from the app and
// no new package: Node's own http module.
import { createHmac, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

type Payment = {
  merchantReference: string;
  /** The order number the app sent as meta. */
  orderNumber: string;
  chapaReference: string;
  amount: number;
  currency: string;
  /** What verify answers: PENDING until the customer "pays" on the checkout page. */
  status: string;
  returnUrl: string;
  callbackUrl: string;
};

export type MockChapaOptions = {
  port: number;
  secretKey: string;
  webhookSecret: string;
  /** Where the app under test listens (for webhooks). */
  appUrl: string;
};

async function body(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

function send(response: ServerResponse, status: number, value: unknown, headers: Record<string, string> = {}) {
  const isText = typeof value === 'string';
  response.writeHead(status, { 'Content-Type': isText ? 'text/html; charset=utf-8' : 'application/json', ...headers });
  response.end(isText ? value : JSON.stringify(value));
}

export function startMockChapa(options: MockChapaOptions): Promise<Server> {
  const byMerchant = new Map<string, Payment>();
  const byChapa = new Map<string, Payment>();
  const idempotent = new Map<string, string>();
  const origin = `http://127.0.0.1:${options.port}`;

  async function webhookFor(payment: Payment, extra: Record<string, unknown> = {}) {
    const raw = JSON.stringify({
      webhook_type: 'payment',
      event: payment.status === 'SUCCESS' ? 'payment.success' : 'payment.failed',
      status: payment.status.toLowerCase(),
      mode: 'test',
      merchant_reference: payment.merchantReference,
      chapa_reference: payment.chapaReference,
      amount: (payment.amount / 100).toFixed(2),
      nonce: randomUUID(),
      ...extra,
    });
    const signature = createHmac('sha256', options.webhookSecret).update(raw).digest('hex');
    return { raw, signature };
  }

  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? '/', origin);
      const path = url.pathname;

      // --- Chapa's API -------------------------------------------------------
      if (path.startsWith('/v2/')) {
        if (request.headers.authorization !== `Bearer ${options.secretKey}`) {
          return send(response, 401, { status: 'failed', error: { code: 'UNAUTHORIZED', message: 'bad key' } });
        }
        if (request.method === 'POST' && path === '/v2/payments/hosted') {
          const key = request.headers['idempotency-key'];
          if (typeof key !== 'string' || key.length < 8) {
            return send(response, 400, { status: 'failed', error: { code: 'INVALID_REQUEST', message: 'Idempotency-Key' } });
          }
          const input = JSON.parse(await body(request)) as Record<string, unknown>;
          const merchantReference = String(input.merchant_reference ?? '');
          const known = idempotent.get(key);
          let payment = known ? byMerchant.get(known) : undefined;
          if (!payment) {
            if (byMerchant.has(merchantReference)) {
              return send(response, 409, { status: 'failed', error: { code: 'INVALID_STATE', message: 'reused' } });
            }
            payment = {
              merchantReference,
              orderNumber: String((input.meta as { order_number?: unknown } | undefined)?.order_number ?? ''),
              chapaReference: `mock${randomUUID().replace(/-/g, '').slice(0, 20)}`,
              amount: Number(input.amount),
              currency: String(input.currency),
              status: 'PENDING',
              returnUrl: String(input.return_url),
              callbackUrl: String(input.callback_url),
            };
            byMerchant.set(merchantReference, payment);
            byChapa.set(payment.chapaReference, payment);
            idempotent.set(key, merchantReference);
          }
          return send(response, 200, {
            status: 'success',
            data: {
              checkout_url: `${origin}/checkout/payment/${payment.chapaReference}`,
              created_at: new Date().toISOString(),
              expires_at: new Date(Date.now() + 60 * 60_000).toISOString(),
            },
          });
        }
        const verify = /^\/v2\/payments\/([^/]+)\/verify$/.exec(path);
        if (request.method === 'GET' && verify) {
          const payment = byMerchant.get(decodeURIComponent(verify[1])) ?? byChapa.get(decodeURIComponent(verify[1]));
          if (!payment) return send(response, 404, { status: 'failed', error: { code: 'NOT_FOUND', message: 'no payment' } });
          return send(response, 200, {
            status: 'success',
            data: {
              status: payment.status.toLowerCase(),
              // Like Chapa's test mode: not the checkout address's last part.
              chapa_reference: `HC${payment.chapaReference.slice(4, 14)}`,
              merchant_reference: payment.merchantReference,
              amount: payment.amount,
              currency: payment.currency,
              payment_method: 'mock',
            },
          });
        }
        return send(response, 404, { status: 'failed', error: { code: 'NOT_FOUND', message: path } });
      }

      // --- The checkout page the customer is sent to --------------------------
      const checkout = /^\/checkout\/payment\/([^/]+)$/.exec(path);
      if (request.method === 'GET' && checkout) {
        const payment = byChapa.get(checkout[1]);
        if (!payment) return send(response, 404, '<h1>Unknown payment</h1>');
        return send(
          response,
          200,
          `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mock Chapa</title>
<h1>Mock Chapa checkout</h1><p id="amount">ETB ${(payment.amount / 100).toFixed(2)}</p><p id="reference">${payment.merchantReference}</p>
<p><a id="pay" href="/checkout/payment/${payment.chapaReference}/finish?result=success">Pay</a></p>
<p><a id="fail" href="/checkout/payment/${payment.chapaReference}/finish?result=failed">Fail</a></p>
<p><a id="back" href="/checkout/payment/${payment.chapaReference}/finish?result=none">Back without paying</a></p>`,
        );
      }
      const finish = /^\/checkout\/payment\/([^/]+)\/finish$/.exec(path);
      if (request.method === 'GET' && finish) {
        const payment = byChapa.get(finish[1]);
        if (!payment) return send(response, 404, '<h1>Unknown payment</h1>');
        const result = url.searchParams.get('result');
        if (result === 'success') payment.status = 'SUCCESS';
        if (result === 'failed') payment.status = 'FAILED';
        response.writeHead(303, { Location: payment.returnUrl });
        return response.end();
      }

      // --- For the tests -------------------------------------------------------
      if (path === '/_test/payment') {
        const payment = byMerchant.get(url.searchParams.get('reference') ?? '');
        if (!payment) return send(response, 404, { error: 'unknown reference' });
        if (request.method === 'POST') {
          const change = JSON.parse(await body(request)) as Partial<Pick<Payment, 'status' | 'amount' | 'currency'>>;
          Object.assign(payment, change);
        }
        return send(response, 200, payment);
      }
      if (request.method === 'GET' && path === '/_test/last') {
        // ?checkout=<Chapa's reference, from the checkout page's address>: that
        // payment, so tests running side by side don't get each other's.
        const checkout = url.searchParams.get('checkout');
        const payments = [...byMerchant.values()];
        const last = checkout ? payments.find((payment) => payment.chapaReference === checkout) : payments.at(-1);
        return send(response, last ? 200 : 404, last ?? { error: 'no payment yet' });
      }
      if (request.method === 'POST' && path === '/_test/webhook') {
        const payment = byMerchant.get(url.searchParams.get('reference') ?? '');
        if (!payment) return send(response, 404, { error: 'unknown reference' });
        const sent = await body(request);
        const extra = sent ? (JSON.parse(sent) as Record<string, unknown>) : {};
        const { raw, signature } = await webhookFor(payment, extra);
        const bad = url.searchParams.get('signature') === 'bad';
        const answer = await fetch(`${options.appUrl}/api/webhooks/chapa`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-chapa-signature': bad ? '0'.repeat(64) : signature },
          body: raw,
        });
        return send(response, 200, { appStatus: answer.status, raw });
      }
      send(response, 404, { error: 'not found' });
    } catch (error) {
      send(response, 500, { error: error instanceof Error ? error.message : 'error' });
    }
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, '127.0.0.1', () => resolve(server));
  });
}
