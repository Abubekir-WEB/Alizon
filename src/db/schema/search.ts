import { date, integer, pgTable, primaryKey, text } from 'drizzle-orm/pg-core';
import { localeEnum } from './enums.ts';

// What shoppers search for (Milestone 8.6), so the owner sees what is wanted
// and what is not found. Counters only: no time of day, no address, no
// session, nothing linking a search to a person. Terms that look personal
// (phone or order numbers, long digit runs) are never written
// (src/server/search-log.ts). Rows older than 180 days are deleted.

export const searchTermCounts = pgTable(
  'search_term_counts',
  {
    /** Day in Addis Ababa. */
    day: date('day', { mode: 'string' }).notNull(),
    locale: localeEnum('locale').notNull(),
    /** Normalized words (src/lib/search-normalize.ts), at most 40 letters. */
    term: text('term').notNull(),
    searches: integer('searches').notNull().default(0),
    /** Searches that found nothing, not even a close spelling. */
    zeroResults: integer('zero_results').notNull().default(0),
  },
  // The key starts with the day, so it also serves "the last 30 days" and the clean-up.
  (t) => [primaryKey({ columns: [t.day, t.locale, t.term] })],
);
