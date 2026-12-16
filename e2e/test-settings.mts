// Settings of the end-to-end test server (e2e/serve-test-build.mts), shared
// with the specs so they can check totals. No imports: Node runs
// serve-test-build.mts directly.

/** Minutes an unpaid order holds its delivery place on the test server, whatever .env.local says. */
export const E2E_PAYMENT_WINDOW_MINUTES = 60;

/** Rate limits x100 on the test server: every test order comes from this one machine. */
export const E2E_RATE_LIMIT_MULTIPLIER = 100;

/** The stand-in for Chapa's API and checkout page (e2e/mock-chapa.mts), started by the test server. */
export const E2E_CHAPA_PORT = 4010;
export const E2E_CHAPA_URL = `http://127.0.0.1:${E2E_CHAPA_PORT}`;
/** Fake keys of the test server: the stand-in checks the Bearer key and signs webhooks with the secret. */
export const E2E_CHAPA_SECRET_KEY = 'CHASECK_TEST-e2e-stand-in';
export const E2E_CHAPA_WEBHOOK_SECRET = 'e2e-webhook-secret-0123456789';
/** The test server's public address (Chapa's return and callback addresses are built from it). */
export const E2E_SITE_URL = 'http://localhost:3100';

/** The stand-in for Gemini (e2e/mock-gemini.mts), started by the test server, and its fake key. */
export const E2E_GEMINI_PORT = 4011;
export const E2E_GEMINI_URL = `http://127.0.0.1:${E2E_GEMINI_PORT}`;
export const E2E_GEMINI_KEY = 'e2e-gemini-key-never-in-the-browser';
