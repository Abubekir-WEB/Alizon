import 'server-only';

// Chapa settings from environment variables (.env.example lists them). Read
// when needed, so a missing or wrong value fails with a clear message that
// never contains the value. Keys are never logged or sent to the browser.

export type ChapaMode = 'test' | 'live';

/** The address of Chapa's API: the same for test and live, the key picks the mode (its docs). */
export const CHAPA_API_BASE = 'https://api.chapa.global';

/** `CHAPA_MODE`: "test" (the default) or "live". Test keys with "test", live keys with "live". */
export function chapaMode(): ChapaMode {
  const raw = process.env.CHAPA_MODE?.trim().toLowerCase() ?? '';
  if (raw === '' || raw === 'test') return 'test';
  if (raw === 'live') return 'live';
  throw new Error('CHAPA_MODE must be "test" or "live" (see .env.example).');
}

/** True while test keys are in use: the admin area shows a TEST MODE banner. */
export function isChapaTestMode(): boolean {
  return chapaMode() === 'test';
}

const PLACEHOLDER = /replace-me|your-key|changeme/i;

function secret(name: 'CHAPA_SECRET_KEY' | 'CHAPA_WEBHOOK_SECRET'): string | null {
  const value = process.env[name]?.trim() ?? '';
  return value && !PLACEHOLDER.test(value) ? value : null;
}

/**
 * Chapa's secret key, or null when it isn't set (the Chapa choice is then
 * hidden at checkout). A key that contradicts CHAPA_MODE is refused: a live key
 * while the shop says "test" (or the other way round) is a setup mistake that
 * Chapa would answer with a 403 anyway.
 */
export function chapaSecretKey(): string | null {
  const key = secret('CHAPA_SECRET_KEY');
  if (key === null) return null;
  const mode = chapaMode();
  if (mode === 'test' && /live/i.test(key)) {
    throw new Error('CHAPA_SECRET_KEY looks like a live key but CHAPA_MODE is "test".');
  }
  if (mode === 'live' && /test/i.test(key)) {
    throw new Error('CHAPA_SECRET_KEY looks like a test key but CHAPA_MODE is "live".');
  }
  return key;
}

/** True while test keys are set and in use: the admin area then shows a TEST MODE banner on every page. */
export function chapaTestModeActive(): boolean {
  return chapaMode() === 'test' && secret('CHAPA_SECRET_KEY') !== null;
}

/** The webhook secret (set in the Chapa dashboard), or null when it isn't set. */
export function chapaWebhookSecret(): string | null {
  return secret('CHAPA_WEBHOOK_SECRET');
}

/** True when payments with Chapa can be started: a key is set. */
export function chapaConfigured(): boolean {
  return chapaSecretKey() !== null;
}

/**
 * Where Chapa's API is. `CHAPA_API_BASE` replaces it only in test mode, so the
 * end-to-end tests can use a local stand-in; in live mode it is ignored.
 */
export function chapaApiBase(): string {
  const override = process.env.CHAPA_API_BASE?.trim();
  if (override && chapaMode() === 'test') return override.replace(/\/+$/, '');
  return CHAPA_API_BASE;
}

/** True when the API address is the test stand-in, not Chapa's. */
export function usesChapaStandIn(): boolean {
  return chapaApiBase() !== CHAPA_API_BASE;
}

/**
 * The shop's public address without a trailing slash: Chapa's callback and
 * return addresses are built from it. Chapa wants HTTPS; in test mode a local
 * address is allowed (a tunnel gives the real one), in live mode it is not.
 */
export function siteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, '') ?? '';
  if (!raw) throw new Error('NEXT_PUBLIC_SITE_URL is not set. Add it to .env.local (see .env.example).');
  if (chapaMode() === 'live' && !raw.startsWith('https://')) {
    throw new Error('NEXT_PUBLIC_SITE_URL must be an https:// address when CHAPA_MODE is "live".');
  }
  return raw;
}
