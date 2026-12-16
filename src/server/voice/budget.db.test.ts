import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { consumeRateLimits, RATE_LIMITS } from '@/server/rate-limit';
import { BudgetReached, chargeVoiceRequest, pauseVoice, resetVoicePause, voiceStatus } from './budget';
import { ProviderBusy } from './provider';

// The shop-wide daily budget and the voice rate limits, against the Neon
// "test" branch (rate_limits table). Each test uses its own far-future day, so
// it starts from an empty window and never meets another test's counts.

const testDatabaseUrl = process.env.DATABASE_URL ?? '';
const day = (n: number) => new Date(Date.UTC(2090, 0, 1) + n * 24 * 60 * 60 * 1000 + Math.floor(Math.random() * 1000) * 24 * 60 * 60 * 1000);

describe.skipIf(!testDatabaseUrl)('voice budget and limits (test database)', { timeout: 60_000 }, () => {
  beforeEach(() => {
    vi.stubEnv('APP_SECRET', 'a-test-secret-that-is-long-enough-123456');
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    vi.stubEnv('VOICE_ENABLED', 'true');
    vi.stubEnv('RATE_LIMIT_MULTIPLIER', '1');
    resetVoicePause();
  });
  afterAll(() => vi.unstubAllEnvs());

  it('turns voice off once the day budget is spent', async () => {
    vi.stubEnv('VOICE_DAILY_REQUEST_BUDGET', '3');
    const now = day(1);
    expect(await voiceStatus(now)).toEqual({ on: true });
    for (let i = 0; i < 3; i++) await chargeVoiceRequest(now);
    await expect(chargeVoiceRequest(now)).rejects.toBeInstanceOf(BudgetReached);
    expect(await voiceStatus(now)).toEqual({ on: false, reason: 'budget' });
  });

  it('lets only one of two requests take the last place', async () => {
    vi.stubEnv('VOICE_DAILY_REQUEST_BUDGET', '1');
    const now = day(2);
    const results = await Promise.allSettled([chargeVoiceRequest(now), chargeVoiceRequest(now)]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected' && result.reason instanceof BudgetReached)).toHaveLength(1);
  });

  it('pauses after a 429, and is off without a key', async () => {
    const now = day(3);
    pauseVoice(now.getTime());
    expect(await voiceStatus(now)).toEqual({ on: false, reason: 'busy' });
    await expect(chargeVoiceRequest(now)).rejects.toBeInstanceOf(ProviderBusy);
    resetVoicePause();
    vi.stubEnv('GEMINI_API_KEY', '');
    expect(await voiceStatus(now)).toEqual({ on: false, reason: 'disabled' });
  });

  it('limits turns per voice session', async () => {
    const now = day(4);
    const session = `session-${now.getTime()}`;
    const turn = () => consumeRateLimits([{ rule: RATE_LIMITS.voicePerSession, identifier: session }], now);
    for (let i = 0; i < RATE_LIMITS.voicePerSession.limit; i++) expect((await turn()).allowed).toBe(true);
    expect((await turn()).allowed).toBe(false);
  });
});
