import 'server-only';
import { consumeRateLimits, type RateLimitRule, rateLimitLeft } from '@/server/rate-limit';
import { voiceConfigured, voiceDailyBudget } from './config';
import { ProviderBusy } from './provider';

// The shop-wide daily request budget (docs/milestone-8-plan.md §7): every
// Gemini call counts one, in the rate_limits table (one bucket for the whole
// shop, a window from midnight to midnight UTC, earlier than Google's midnight
// Pacific). When it is used up, or Google answered 429, voice is off and the
// widget offers search instead.

const SHOP = 'shop';
/** After a 429, no Gemini call for this long (kept per server instance). */
const PAUSE_MS = 10 * 60 * 1000;

const dailyRule = (): RateLimitRule => ({ bucket: 'voice-day', limit: voiceDailyBudget(), windowSeconds: 24 * 60 * 60 });

let pausedUntil = 0;

export class BudgetReached extends Error {
  constructor() {
    super('voice daily budget reached');
  }
}

/** Counts one Gemini request against today's budget; throws when voice is paused or the budget is spent. */
export async function chargeVoiceRequest(now: Date = new Date()): Promise<void> {
  if (now.getTime() < pausedUntil) throw new ProviderBusy();
  const result = await consumeRateLimits([{ rule: dailyRule(), identifier: SHOP }], now);
  if (!result.allowed) throw new BudgetReached();
}

/** Google said 429: stop calling it for a while (shortcut: per instance, not shared; a few extra 429s at most). */
export function pauseVoice(now: number = Date.now()): void {
  pausedUntil = now + PAUSE_MS;
}

export type VoiceStatus = { on: true } | { on: false; reason: 'disabled' | 'busy' | 'budget' };

export async function voiceStatus(now: Date = new Date()): Promise<VoiceStatus> {
  if (!voiceConfigured()) return { on: false, reason: 'disabled' };
  if (now.getTime() < pausedUntil) return { on: false, reason: 'busy' };
  if (!(await rateLimitLeft(dailyRule(), SHOP, now))) return { on: false, reason: 'budget' };
  return { on: true };
}

/** For tests: forget a pause. */
export function resetVoicePause(): void {
  pausedUntil = 0;
}
