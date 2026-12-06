// Database schema (Drizzle ORM), one file per area. Milestone 1 adds the
// catalog; carts, orders, delivery, payments, admin and audit follow.
//
// Rules (CLAUDE.md):
// - Money columns are integer santim (`integer` / `bigint`), never float or real.
// - Times are `timestamp({ withTimezone: true })` (stored as UTC).
// - The app's db client (src/db/client.ts) uses the `drizzle-orm/neon-serverless`
//   driver (WebSocket Pool) for interactive transactions; `neon-http` can't do them.
export * from './catalog.ts';
export * from './enums.ts';
