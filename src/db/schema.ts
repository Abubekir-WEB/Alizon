// Database schema (Drizzle ORM). Empty until the first feature adds tables.
//
// Rules (CLAUDE.md):
// - Money columns are integer santim (`integer` / `bigint`), never float or real.
// - Times are `timestamp({ withTimezone: true })` (stored as UTC).
// - Use the `drizzle-orm/neon-serverless` driver (WebSocket Pool) for the app's
//   db client: it supports the interactive transactions we need for payments,
//   stock and delivery slots. `neon-http` does not.
export {};
