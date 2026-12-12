import 'server-only';
import { and, asc, count, desc, eq, gte, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { adminUsers, auditLog } from '@/db/schema';
import { addDays, type LocalDate, localTimeToUtc } from '@/lib/addis-time';
import { type AdminContext, authorize } from './auth';
import { isLocalDate } from './delivery';

// The audit log for the owner (Milestone 4, audit.view): every change to
// orders, payments, stock, prices, delivery and admins, newest first. Entries
// hold no personal data (src/server/audit.ts), so they can be shown as they are.

const AUDIT_PAGE_SIZE = 50;
const idSchema = z.coerce.number().int().positive().max(2_147_483_647);

export type AuditEntryView = {
  id: number;
  occurredAt: Date;
  actorType: 'customer' | 'admin' | 'system';
  actorName: string | null;
  action: string;
  entityType: string;
  entityId: string;
  before: unknown;
  after: unknown;
};

export type AuditPage = {
  entries: AuditEntryView[];
  filter: { type: string; admin: number | null; day: LocalDate | null };
  types: string[];
  admins: { id: number; name: string }[];
  page: number;
  pages: number;
  total: number;
};

/** The audit log, newest first, 50 entries a page: by kind of thing changed, by admin, by Addis Ababa day. */
export async function listAuditEntries(
  input: { type?: unknown; admin?: unknown; day?: unknown; page?: unknown },
  context: AdminContext,
): Promise<AuditPage> {
  await authorize(context, 'audit.view');
  const db = getDb();
  const types = (await db.selectDistinct({ type: auditLog.entityType }).from(auditLog).orderBy(asc(auditLog.entityType))).map(
    (row) => row.type,
  );
  const admins = await db.select({ id: adminUsers.id, name: adminUsers.name }).from(adminUsers).orderBy(asc(adminUsers.name));
  const type = typeof input.type === 'string' && types.includes(input.type) ? input.type : '';
  const adminId = idSchema.safeParse(input.admin);
  const admin = adminId.success && admins.some((row) => row.id === adminId.data) ? adminId.data : null;
  const day = isLocalDate(input.day) ? input.day : null;
  const where = and(
    type ? eq(auditLog.entityType, type) : undefined,
    admin === null ? undefined : and(eq(auditLog.actorType, 'admin'), eq(auditLog.actorId, String(admin))),
    day === null
      ? undefined
      : and(gte(auditLog.occurredAt, localTimeToUtc(day, 0)), lt(auditLog.occurredAt, localTimeToUtc(addDays(day, 1), 0))),
  );
  const [{ total }] = await db.select({ total: count() }).from(auditLog).where(where);
  const pages = Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE));
  const requested = z.coerce.number().int().min(1).max(100_000).catch(1).parse(input.page ?? 1);
  const page = Math.min(requested, pages);
  const rows = await db
    .select({
      id: auditLog.id,
      occurredAt: auditLog.occurredAt,
      actorType: auditLog.actorType,
      actorName: adminUsers.name,
      action: auditLog.action,
      entityType: auditLog.entityType,
      entityId: auditLog.entityId,
      before: auditLog.before,
      after: auditLog.after,
    })
    .from(auditLog)
    .leftJoin(
      adminUsers,
      and(eq(auditLog.actorType, 'admin'), eq(auditLog.actorId, sql<string>`${adminUsers.id}::text`)),
    )
    .where(where)
    .orderBy(desc(auditLog.occurredAt), desc(auditLog.id))
    .limit(AUDIT_PAGE_SIZE)
    .offset((page - 1) * AUDIT_PAGE_SIZE);
  return { entries: rows, filter: { type, admin, day }, types, admins, page, pages, total };
}
