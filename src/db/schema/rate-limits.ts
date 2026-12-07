import { index, integer, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';

// Fixed-window rate limits (src/server/rate-limit.ts), in Postgres so they hold
// across server instances without another service. Keys are HMAC hashes: no IP
// address or phone number is stored. Old windows are deleted as new ones come.

export const rateLimits = pgTable(
  'rate_limits',
  {
    /** What is limited, e.g. "order-ip" or "lookup-number". */
    bucket: text('bucket').notNull(),
    keyHash: text('key_hash').notNull(),
    windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
    count: integer('count').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.bucket, t.keyHash, t.windowStart] }),
    index('rate_limits_window_start_idx').on(t.windowStart),
  ],
);
