// Settings of the end-to-end test server (e2e/serve-test-build.mts), shared
// with the specs so they can check totals. No imports: Node runs
// serve-test-build.mts directly.

/** Minutes an unpaid order holds its delivery place on the test server, whatever .env.local says. */
export const E2E_PAYMENT_WINDOW_MINUTES = 60;

/** Rate limits x100 on the test server: every test order comes from this one machine. */
export const E2E_RATE_LIMIT_MULTIPLIER = 100;
