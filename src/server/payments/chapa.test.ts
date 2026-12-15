import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChapaError, chapaApi, chapaSignatureValid, isTrustedCheckoutUrl } from './chapa';
import { chapaSecretKey, chapaTestModeActive, chapaWebhookSecret, chapaApiBase, siteUrl } from './config';

const SECRET = 'webhook-secret-for-tests';
const sign = (body: string, secret = SECRET) => createHmac('sha256', secret).update(body).digest('hex');
const bytes = (text: string) => new TextEncoder().encode(text);

describe('webhook signatures', () => {
  const body = '{"event":"payment.success","merchant_reference":"AZ4K7PLM3XQ9WC2D"}';

  it('accept the HMAC-SHA256 of the exact body in lowercase hex', () => {
    expect(chapaSignatureValid(bytes(body), sign(body), SECRET)).toBe(true);
  });

  it('accept uppercase hex too (the same bytes)', () => {
    expect(chapaSignatureValid(bytes(body), sign(body).toUpperCase(), SECRET)).toBe(true);
  });

  it('refuse a body changed by one character, or signed with another secret', () => {
    expect(chapaSignatureValid(bytes(`${body} `), sign(body), SECRET)).toBe(false);
    expect(chapaSignatureValid(bytes(body), sign(body, 'another-secret'), SECRET)).toBe(false);
  });

  it('refuse a missing, empty or malformed header', () => {
    for (const header of [null, undefined, '', 'abc', 'z'.repeat(64), sign(body).slice(0, 63), `${sign(body)}00`]) {
      expect(chapaSignatureValid(bytes(body), header, SECRET), String(header)).toBe(false);
    }
  });
});

describe('Chapa settings', () => {
  beforeEach(() => {
    vi.stubEnv('CHAPA_MODE', 'test');
    vi.stubEnv('CHAPA_SECRET_KEY', 'CHASECK_TEST-unit-test-key');
    vi.stubEnv('CHAPA_WEBHOOK_SECRET', SECRET);
    vi.stubEnv('CHAPA_API_BASE', '');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://alizon.example/');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('treat a placeholder like no key at all', () => {
    vi.stubEnv('CHAPA_SECRET_KEY', 'CHASECK_TEST-replace-me');
    vi.stubEnv('CHAPA_WEBHOOK_SECRET', 'replace-me');
    expect(chapaSecretKey()).toBeNull();
    expect(chapaWebhookSecret()).toBeNull();
    expect(chapaTestModeActive()).toBe(false);
  });

  it('refuse a key that contradicts the mode', () => {
    vi.stubEnv('CHAPA_SECRET_KEY', 'CHASECK-live-abc');
    expect(() => chapaSecretKey()).toThrow(/live key/);
    vi.stubEnv('CHAPA_MODE', 'live');
    vi.stubEnv('CHAPA_SECRET_KEY', 'CHASECK_TEST-abc');
    expect(() => chapaSecretKey()).toThrow(/test key/);
  });

  it('never put a key in the message of the error', () => {
    vi.stubEnv('CHAPA_SECRET_KEY', 'CHASECK-live-abc-SECRETVALUE');
    try {
      chapaSecretKey();
      expect.unreachable();
    } catch (error) {
      expect(String((error as Error).message)).not.toContain('SECRETVALUE');
    }
  });

  it('use the API address override only in test mode', () => {
    vi.stubEnv('CHAPA_API_BASE', 'http://127.0.0.1:4010/');
    expect(chapaApiBase()).toBe('http://127.0.0.1:4010');
    vi.stubEnv('CHAPA_MODE', 'live');
    vi.stubEnv('CHAPA_SECRET_KEY', 'CHASECK-live-abc');
    expect(chapaApiBase()).toBe('https://api.chapa.global');
  });

  it('want an https site address in live mode', () => {
    expect(siteUrl()).toBe('https://alizon.example');
    vi.stubEnv('CHAPA_MODE', 'live');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://localhost:3000');
    expect(() => siteUrl()).toThrow(/https/);
  });

  it('open only Chapa’s own https addresses', () => {
    expect(isTrustedCheckoutUrl('https://checkout.chapa.co/checkout/payment/abc')).toBe(true);
    expect(isTrustedCheckoutUrl('https://checkout.chapa.global/x')).toBe(true);
    expect(isTrustedCheckoutUrl('http://checkout.chapa.co/x')).toBe(false);
    expect(isTrustedCheckoutUrl('https://chapa.co.evil.example/x')).toBe(false);
    expect(isTrustedCheckoutUrl('https://evil.example/chapa.co')).toBe(false);
    expect(isTrustedCheckoutUrl('javascript:alert(1)')).toBe(false);
  });
});

describe('the Chapa client', () => {
  const KEY = 'CHASECK_TEST-client-secret-value';
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubEnv('CHAPA_MODE', 'test');
    vi.stubEnv('CHAPA_SECRET_KEY', KEY);
    vi.stubEnv('CHAPA_API_BASE', '');
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const reply = (status: number, body: unknown) =>
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

  const input = {
    amountSantim: 125000,
    merchantReference: 'AZ4K7PLM3XQ9WC2D',
    idempotencyKey: '11111111-2222-4333-8444-555555555555',
    returnUrl: 'https://alizon.example/api/payments/chapa/return/AZ4K7PLM3XQ9WC2D',
    callbackUrl: 'https://alizon.example/api/payments/chapa/callback/AZ4K7PLM3XQ9WC2D',
    meta: { order_number: '123456' },
  };

  it('starts a hosted checkout with the amount in santim, the key and an Idempotency-Key', async () => {
    reply(200, {
      status: 'success',
      data: { checkout_url: 'https://checkout.chapa.co/checkout/payment/abc', created_at: '2026-12-12T10:00:00Z', expires_at: '2026-12-12T11:00:00Z' },
    });
    const result = await chapaApi.initialize(input);
    expect(result.checkoutUrl).toBe('https://checkout.chapa.co/checkout/payment/abc');
    expect(result.expiresAt?.toISOString()).toBe('2026-12-12T11:00:00.000Z');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit & { headers: Record<string, string> }];
    expect(url).toBe('https://api.chapa.global/v2/payments/hosted');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(init.headers['Idempotency-Key']).toBe(input.idempotencyKey);
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body).toMatchObject({ amount: 125000, currency: 'ETB', merchant_reference: input.merchantReference });
    expect(Number.isInteger(body.amount)).toBe(true);
    // Nothing about the customer goes to Chapa.
    expect(JSON.stringify(body)).not.toMatch(/phone|name|address|email/i);
  });

  it('refuses a checkout address that is not Chapa’s', async () => {
    reply(200, { status: 'success', data: { checkout_url: 'https://evil.example/pay' } });
    await expect(chapaApi.initialize(input)).rejects.toMatchObject({ kind: 'bad_response', code: 'UNTRUSTED_CHECKOUT_URL' });
  });

  it('turns an error answer into an error with the code, without a key in it', async () => {
    reply(409, { status: 'failed', error: { code: 'INVALID_STATE', message: `reused ${KEY}` } });
    const error = await chapaApi.initialize(input).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ChapaError);
    expect(error).toMatchObject({ kind: 'http', httpStatus: 409, code: 'INVALID_STATE' });
    expect(JSON.stringify(error) + String((error as Error).message)).not.toContain(KEY);
  });

  it('reports a lost connection or a timeout as such, so the same key is reused', async () => {
    fetchMock.mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'TimeoutError' }));
    await expect(chapaApi.initialize(input)).rejects.toMatchObject({ kind: 'timeout' });
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(chapaApi.initialize(input)).rejects.toMatchObject({ kind: 'network' });
  });

  it('refuses to start without a key, or for less than 1 birr', async () => {
    await expect(chapaApi.initialize({ ...input, amountSantim: 99 })).rejects.toBeInstanceOf(ChapaError);
    vi.stubEnv('CHAPA_SECRET_KEY', '');
    await expect(chapaApi.initialize(input)).rejects.toMatchObject({ kind: 'not_configured' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('verifies by our merchant reference and keeps only what it needs', async () => {
    reply(200, {
      status: 'success',
      data: {
        status: 'success',
        chapa_reference: 'chapa-ref-1',
        merchant_reference: 'AZ4K7PLM3XQ9WC2D',
        amount: 125000,
        currency: 'etb',
        payment_method: 'telebirr',
        processor_reference: 'P-1',
        service_fee: '3750',
        created_at: '2026-12-12T10:00:00Z',
        updated_at: '2026-12-12T10:01:00Z',
        customer: { phone_number: '0911234567', email: 'x@y.z' },
      },
    });
    const result = await chapaApi.verify('AZ4K7PLM3XQ9WC2D');
    expect(result.kind).toBe('found');
    if (result.kind !== 'found') return;
    expect(result.verified).toEqual({
      status: 'SUCCESS',
      chapaReference: 'chapa-ref-1',
      merchantReference: 'AZ4K7PLM3XQ9WC2D',
      amountSantim: 125000,
      currency: 'ETB',
    });
    expect(result.stored.serviceFeeSantim).toBe(3750);
    expect(JSON.stringify(result.stored)).not.toMatch(/0911234567|x@y\.z/);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.chapa.global/v2/payments/AZ4K7PLM3XQ9WC2D/verify');
    expect(init.method).toBe('GET');
  });

  it('does not accept an amount that is not a whole number of cents', async () => {
    for (const amount of [1250.5, '1250.50', -5, 'abc']) {
      reply(200, { status: 'success', data: { status: 'success', merchant_reference: 'AZ4K7PLM3XQ9WC2D', amount, currency: 'ETB' } });
      const result = await chapaApi.verify('AZ4K7PLM3XQ9WC2D');
      expect(result.kind === 'found' && result.verified.amountSantim, String(amount)).toBeNull();
    }
  });

  it('answers not_found for a 404 and throws for other failures', async () => {
    reply(404, { status: 'failed', error: { code: 'NOT_FOUND' } });
    await expect(chapaApi.verify('AZ4K7PLM3XQ9WC2D')).resolves.toMatchObject({ kind: 'not_found' });
    reply(500, { status: 'failed' });
    await expect(chapaApi.verify('AZ4K7PLM3XQ9WC2D')).rejects.toMatchObject({ kind: 'http', httpStatus: 500 });
    fetchMock.mockResolvedValueOnce(new Response('<html>bad gateway</html>', { status: 502 }));
    await expect(chapaApi.verify('AZ4K7PLM3XQ9WC2D')).rejects.toMatchObject({ kind: 'http', httpStatus: 502 });
  });

  it('treats a 200 answer that does not look like Chapa’s as a bad response', async () => {
    reply(200, { status: 'success', data: { nothing: true } });
    await expect(chapaApi.verify('AZ4K7PLM3XQ9WC2D')).rejects.toMatchObject({ kind: 'bad_response' });
  });
});
