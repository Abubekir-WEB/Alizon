import { bigint, index, jsonb, pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

// Audit log (CLAUDE.md "Admin and audit"): who changed what, before and after,
// and when, for every change to orders, payments, stock and prices. Rows are
// only ever added. No personal data in it: an order entry records its number,
// status and totals, not the customer's name, phone or address.

export const auditActorTypeEnum = pgEnum('audit_actor_type', ['customer', 'admin', 'system']);

export const auditLog = pgTable(
  'audit_log',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
    actorType: auditActorTypeEnum('actor_type').notNull(),
    /** The admin's id; empty for guest customers and the system. */
    actorId: text('actor_id'),
    /** What happened, e.g. "order.created", "stock.decremented". */
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    before: jsonb('before'),
    after: jsonb('after'),
  },
  (t) => [
    index('audit_log_entity_idx').on(t.entityType, t.entityId, t.occurredAt),
    // The owner's audit view (Milestone 4): newest first, and by admin.
    index('audit_log_occurred_at_idx').on(t.occurredAt),
    index('audit_log_actor_idx').on(t.actorId, t.occurredAt),
  ],
);
