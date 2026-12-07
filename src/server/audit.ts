import 'server-only';
import type { Db } from '@/db/client';
import { auditLog } from '@/db/schema';

/** A database transaction (what `db.transaction` passes to its callback). */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export type AuditEntry = {
  actorType: 'customer' | 'admin' | 'system';
  /** The admin's id; null for guest customers and the system. */
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  before: unknown;
  after: unknown;
};

/**
 * Writes audit log entries (CLAUDE.md "Admin and audit") inside the caller's
 * transaction, so they are saved exactly when the change itself is. Never put
 * a customer's name, phone or address in `before` / `after`.
 */
export async function writeAudit(tx: Tx, entries: AuditEntry[]): Promise<void> {
  if (entries.length === 0) return;
  await tx.insert(auditLog).values(entries);
}
