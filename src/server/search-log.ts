import 'server-only';
import { lt, sql } from 'drizzle-orm';
import type { Locale } from 'next-intl';
import { getDb } from '@/db/client';
import { searchTermCounts } from '@/db/schema';
import { addDays, localDate } from '@/lib/addis-time';
import { searchTokens } from '@/lib/search-normalize';
import { redactPersonalData } from '@/server/voice/redact';

// Anonymous search counts (Milestone 8.6): what was searched, per day and
// language, and how often nothing was found. No time, address or session.

const MAX_TERM_LENGTH = 40;
const KEEP_DAYS = 180;

/** The normalized term to count, or null when it must not be stored (it may be personal, or is too long to be a product). */
export function searchTermToLog(query: string): string | null {
  if (redactPersonalData(query).removed) return null; // phone, order number, email
  if (/\d{6,}/.test(query.replace(/[\s.-]/g, ''))) return null; // any other long number
  const term = searchTokens(query).join(' ');
  if (!term || Array.from(term).length > MAX_TERM_LENGTH) return null;
  return term;
}

/** Counts one search (one page view of results). Never throws: counting must not break search. */
export async function recordSearch(input: { query: string; found: number; locale: Locale }, now = new Date()): Promise<void> {
  const term = searchTermToLog(input.query);
  if (!term) return;
  const day = localDate(now);
  const zero = input.found === 0 ? 1 : 0;
  try {
    const db = getDb();
    await db
      .insert(searchTermCounts)
      .values({ day, locale: input.locale, term, searches: 1, zeroResults: zero })
      .onConflictDoUpdate({
        target: [searchTermCounts.day, searchTermCounts.locale, searchTermCounts.term],
        set: { searches: sql`${searchTermCounts.searches} + 1`, zeroResults: sql`${searchTermCounts.zeroResults} + ${zero}` },
      });
    // Now and then, forget old days (like the rate limits).
    if (Math.random() < 0.02) await db.delete(searchTermCounts).where(lt(searchTermCounts.day, addDays(day, -KEEP_DAYS)));
  } catch {
    // A lost count is fine; the error would only repeat the term.
  }
}
