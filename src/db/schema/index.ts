// Database schema (Drizzle ORM), one file per area. Milestone 1 adds the
// catalog, Milestone 2 orders, the audit log and rate limits, Milestone 3
// delivery areas and slots, Milestone 4 admin accounts, bank-transfer
// payments and stock adjustments, Milestone 5 payment attempts, Chapa
// verifications and webhooks, and the shop's payment settings. Milestone 6 adds
// tracking links, the notification outbox, message templates, order comments
// and the shop's contact settings. Milestone 8.6 adds anonymous search counts
// and saved lists; seasonal banners follow it.
//
// Rules (CLAUDE.md):
// - Money columns are integer santim (`integer` / `bigint`), never float or real.
// - Times are `timestamp({ withTimezone: true })` (stored as UTC).
// - The app's db client (src/db/client.ts) uses the `drizzle-orm/neon-serverless`
//   driver (WebSocket Pool) for interactive transactions; `neon-http` can't do them.
export * from './admin.ts';
export * from './audit.ts';
export * from './banners.ts';
export * from './catalog.ts';
export * from './delivery.ts';
export * from './enums.ts';
export * from './lists.ts';
export * from './orders.ts';
export * from './payments.ts';
export * from './notifications.ts';
export * from './rate-limits.ts';
export * from './search.ts';
