import { createTranslator } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../../messages/en.json';

// No words the shopper said or typed, no audio and no key in the logs of the
// voice routes (docs/milestone-8-plan.md §5, §9). The routes run with a fake
// Gemini; every console line they write is checked.

const PHONE = '0911234567';
const ORDER = '7KQ4-M2XP';
const ADDRESS = 'Bole Road near the green mosque';
const KEY = 'gemini-key-that-must-never-be-logged';

vi.mock('next-intl/server', () => ({
  getTranslations: async ({ namespace }: { namespace: never }) => createTranslator({ locale: 'en', messages: en, namespace }),
  getMessages: async () => en,
}));
const jar = new Map<string, string>();
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined), set: (name: string, value: string) => jar.set(name, value), has: (name: string) => jar.has(name) }),
  headers: async () => new Headers({ 'x-request-id': 'req-1' }),
}));
vi.mock('@/actions/request', () => ({
  clientAddress: async () => '10.0.0.1',
  readCart: async () => [],
  readDeliveryZone: async () => undefined,
  readOrderAccess: async () => undefined,
  writeCart: vi.fn(),
  writeReorderSummary: vi.fn(),
  writeDeliveryZone: vi.fn(),
}));
vi.mock('@/server/rate-limit', () => ({
  RATE_LIMITS: { voicePerAddress: {}, voicePerSession: {}, voicePerSessionDay: {}, speechPerSession: {} },
  consumeRateLimits: async () => ({ allowed: true }),
}));
vi.mock('@/server/catalog-cache', () => ({ getCachedProductVocabulary: async () => ['Rice'] }));
const fake = vi.hoisted(() => ({ charges: 0, synthesize: undefined as undefined | (() => Promise<never>) }));
vi.mock('@/server/voice/budget', () => ({ BudgetReached: class extends Error {}, chargeVoiceRequest: async () => void fake.charges++, pauseVoice: () => {} }));
vi.mock('@/server/voice/config', () => ({
  voiceConfigured: () => true,
  voiceProviders: () => ({
    speech: {
      listenLocales: ['am', 'en'],
      voiceLocales: ['am', 'en'],
      transcribe: async () => ({ text: `my phone is ${PHONE}, order ${ORDER}, I live at ${ADDRESS}` }),
      synthesize: async () => (fake.synthesize ? fake.synthesize() : { audio: new TextEncoder().encode('RIFF-secret-audio'), mimeType: 'audio/wav' }),
    },
    llm: {
      generate: async () => ({ text: `Delivered to ${ADDRESS}.`, calls: [], steps: [] }),
      toolResult: () => ({}),
      userInput: (text: string) => ({ text }),
    },
  }),
}));

const lines: string[] = [];
beforeEach(() => {
  vi.stubEnv('GEMINI_API_KEY', KEY);
  for (const level of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(' ')));
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  lines.length = 0;
});

const json = (url: string, body: unknown) =>
  new Request(`http://shop.test${url}`, { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify(body) });

function expectCleanLogs() {
  expect(lines.length).toBeGreaterThan(0);
  const all = lines.join('\n');
  for (const secret of [PHONE, '911234567', ORDER, '7KQ4', 'Bole', 'mosque', 'RIFF', 'secret-audio', KEY]) expect(all).not.toContain(secret);
}

describe('voice routes keep personal data out of the logs', () => {
  it('/api/voice/stt', async () => {
    const { POST } = await import('./stt/route');
    const form = new FormData();
    form.set('locale', 'en');
    form.set('audio', new Blob([new TextEncoder().encode('RIFF-secret-audio')], { type: 'audio/webm;codecs=opus' }), 'speech');
    const response = await POST(new Request('http://shop.test/api/voice/stt', { method: 'POST', headers: { 'sec-fetch-site': 'same-origin' }, body: form }));
    const body = (await response.json()) as { text: string; reply?: string };
    expect(body.text).not.toContain(PHONE);
    expect(body.text).not.toMatch(/7KQ4/);
    expect(body.reply).toBe(en.Voice.reply.personalData);
    expectCleanLogs();
  });

  it('/api/assistant', async () => {
    const { POST } = await import('../assistant/route');
    await POST(json('/api/assistant', { locale: 'en', text: `send rice to ${ADDRESS}, phone ${PHONE}` }));
    const response = await POST(json('/api/assistant', { locale: 'en', text: `send rice to ${ADDRESS}` }));
    expect(response.status).toBe(200);
    expectCleanLogs();
  });

  it('/api/voice/tts', async () => {
    const { POST } = await import('./tts/route');
    const response = await POST(json('/api/voice/tts', { locale: 'en', text: `Delivered to ${ADDRESS}.` }));
    expect(response.headers.get('content-type')).toBe('audio/wav');
    expect(await response.text()).toBe('RIFF-secret-audio');
    const refused = await POST(json('/api/voice/tts', { locale: 'en', text: `Call ${PHONE}` }));
    expect(refused.status).toBe(400);
    expectCleanLogs();
  });

  it('refuse other sites, Afaan Oromoo speech and oversized audio', async () => {
    const { POST } = await import('./stt/route');
    const form = (locale: string, size: number) => {
      const data = new FormData();
      data.set('locale', locale);
      data.set('audio', new Blob([new Uint8Array(size)], { type: 'audio/webm' }), 'speech');
      return data;
    };
    const send = (data: FormData, site = 'same-origin') =>
      POST(new Request('http://shop.test/api/voice/stt', { method: 'POST', headers: { 'sec-fetch-site': site }, body: data }));
    expect((await send(form('en', 10), 'cross-site')).status).toBe(403);
    expect((await send(form('om', 10))).status).toBe(400);
    expect((await send(form('en', 1024 * 1024 + 1))).status).toBe(413);
  });
});

describe('/api/voice/tts after Google refuses speech (429)', () => {
  it('stays silent for a while without calling Google or charging the budget', async () => {
    const { POST } = await import('./tts/route');
    const { ProviderBusy } = await import('@/server/voice/provider');
    let calls = 0;
    fake.synthesize = async () => {
      calls++;
      throw new ProviderBusy();
    };
    fake.charges = 0;
    expect((await POST(json('/api/voice/tts', { locale: 'en', text: 'Rice added.' }))).status).toBe(503);
    expect((await POST(json('/api/voice/tts', { locale: 'en', text: 'Your cart has 2 items.' }))).status).toBe(503);
    expect(calls).toBe(1);
    expect(fake.charges).toBe(1);
    fake.synthesize = undefined;
  });
});
