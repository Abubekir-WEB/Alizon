import 'server-only';
import { randomUUID } from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { hasLocale, type Locale } from 'next-intl';
import { clientAddress } from '@/actions/request';
import { routing } from '@/i18n/routing';
import { log, requestIdOf } from '@/server/log';
import { consumeRateLimits, type RateLimitRule, RATE_LIMITS } from '@/server/rate-limit';

// Shared by the voice routes (/api/assistant, /api/voice/*): the voice session
// cookie, rate limits and the log line. Logs carry no words the shopper said
// or typed, no audio and no tool arguments: only what happened and how long
// it took (docs/milestone-8-plan.md §5).

/** Random id of this browser's voice conversation: only for rate limits and confirmations. */
const VOICE_COOKIE = 'alizon_voice';
const VOICE_COOKIE_MAX_AGE_SECONDS = 24 * 60 * 60;

export async function voiceSessionKey(): Promise<string> {
  const jar = await cookies();
  const current = jar.get(VOICE_COOKIE)?.value;
  if (current && /^[0-9a-f-]{36}$/.test(current)) return current;
  const key = randomUUID();
  jar.set(VOICE_COOKIE, key, {
    path: '/',
    maxAge: VOICE_COOKIE_MAX_AGE_SECONDS,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    httpOnly: true,
  });
  return key;
}

export function localeOf(value: unknown): Locale | null {
  return typeof value === 'string' && hasLocale(routing.locales, value) ? value : null;
}

/** Counts this request against the address's and the session's limits. */
export async function voiceAllowed(sessionKey: string, sessionRules: RateLimitRule[]): Promise<boolean> {
  const address = await clientAddress();
  const result = await consumeRateLimits([
    { rule: RATE_LIMITS.voicePerAddress, identifier: address },
    ...sessionRules.map((rule) => ({ rule, identifier: sessionKey })),
  ]);
  return result.allowed;
}

export async function logVoice(event: string, fields: Record<string, string | number | boolean | undefined>): Promise<void> {
  log('info', event, fields, requestIdOf(await headers()));
}
