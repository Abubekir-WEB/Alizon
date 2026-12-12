import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt } from 'drizzle-orm';
import { type Db, getDb } from '@/db/client';
import { retryOnConnectionError } from '@/db/connection-error';
import { adminSessions, adminUsers } from '@/db/schema';
import { logError } from '@/server/log-error';
import { type AdminRole, can, type Permission } from './permissions';

// Admin sessions (Milestone 4). The cookie holds a random 32-byte token; the
// database keeps only its SHA-256, so a copy of the database can't be used to
// sign in. A session ends after ADMIN_SESSION_IDLE_MS without use or
// ADMIN_SESSION_MAX_MS in all, on logout, and when the admin's password, role
// or access changes (their sessions are deleted).
//
// Every admin server function starts with authorize(context, permission): the
// one place that checks who is asking and what their role allows. Pages and
// actions pass the cookie's token in; they never decide access themselves.

export const ADMIN_SESSION_IDLE_MS = 2 * 60 * 60 * 1000;
export const ADMIN_SESSION_MAX_MS = 12 * 60 * 60 * 1000;
/** last_seen_at is written at most this often, not on every page. */
const TOUCH_EVERY_MS = 60 * 1000;

/** What admin functions get from the request (src/actions/admin/session.ts). */
export type AdminContext = { session: string | undefined; now?: Date };

export type Admin = { id: number; name: string; email: string; role: AdminRole; mustChangePassword: boolean };

export type AdminAuthProblem = 'unauthenticated' | 'forbidden' | 'must_change_password';

/** Thrown by authorize(); actions and pages turn it into a login page or a refusal. */
export class AdminAuthError extends Error {
  constructor(readonly problem: AdminAuthProblem) {
    super(`Admin access refused: ${problem}`);
    this.name = 'AdminAuthError';
  }
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** A new random session token (base64url, 43 characters). */
export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** Saves a new session for `adminId`; returns the token for the cookie. */
export async function createSession(adminId: number, now: Date, db: Db = getDb()): Promise<string> {
  const token = newSessionToken();
  await db.insert(adminSessions).values({
    tokenHash: hashSessionToken(token),
    adminId,
    createdAt: now,
    lastSeenAt: now,
    expiresAt: new Date(now.getTime() + ADMIN_SESSION_MAX_MS),
  });
  return token;
}

/** The signed-in admin for a session token, or null (no, ended or unknown session, inactive admin). */
export async function currentAdmin(context: AdminContext): Promise<Admin | null> {
  const token = context.session;
  if (!token || !TOKEN_PATTERN.test(token)) return null;
  const now = context.now ?? new Date();
  const db = getDb();
  const tokenHash = hashSessionToken(token);
  // Every admin page and action reads this first, often several times, so a
  // connection that fails to open (slow network, Neon waking up) is tried
  // once more; a read is safe to repeat.
  const [row] = await retryOnConnectionError(
    () =>
      db
        .select({
          id: adminUsers.id,
          name: adminUsers.name,
          email: adminUsers.email,
          role: adminUsers.role,
          mustChangePassword: adminUsers.mustChangePassword,
          lastSeenAt: adminSessions.lastSeenAt,
        })
        .from(adminSessions)
        .innerJoin(adminUsers, eq(adminUsers.id, adminSessions.adminId))
        .where(and(eq(adminSessions.tokenHash, tokenHash), gt(adminSessions.expiresAt, now), eq(adminUsers.isActive, true)))
        .limit(1),
    (error) => logError('currentAdmin, trying once more', error),
  );
  if (!row) return null;
  if (now.getTime() - row.lastSeenAt.getTime() > ADMIN_SESSION_IDLE_MS) {
    await db.delete(adminSessions).where(eq(adminSessions.tokenHash, tokenHash));
    return null;
  }
  if (now.getTime() - row.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
    await db.update(adminSessions).set({ lastSeenAt: now }).where(eq(adminSessions.tokenHash, tokenHash));
  }
  return { id: row.id, name: row.name, email: row.email, role: row.role, mustChangePassword: row.mustChangePassword };
}

/**
 * The signed-in admin, if their role allows `permission`; otherwise throws
 * AdminAuthError. An admin who must choose a new password may only do that.
 */
export async function authorize(context: AdminContext, permission: Permission): Promise<Admin> {
  return checkAccess(await currentAdmin(context), permission);
}

/** authorize()'s decision for an admin already looked up (null: not signed in). */
export function checkAccess(admin: Admin | null, permission: Permission): Admin {
  if (!admin) throw new AdminAuthError('unauthenticated');
  if (admin.mustChangePassword && permission !== 'account.self') throw new AdminAuthError('must_change_password');
  if (!can(admin.role, permission)) throw new AdminAuthError('forbidden');
  return admin;
}

/** Ends one session (logout). */
export async function endSession(token: string | undefined): Promise<void> {
  if (!token || !TOKEN_PATTERN.test(token)) return;
  await getDb().delete(adminSessions).where(eq(adminSessions.tokenHash, hashSessionToken(token)));
}

/** The audit log's actor for an admin. */
export function adminActor(admin: Pick<Admin, 'id'>) {
  return { actorType: 'admin' as const, actorId: String(admin.id) };
}
