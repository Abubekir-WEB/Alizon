import 'server-only';
import { eq, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { dummyPasswordHash, normalizeEmail, PASSWORD_MAX_LENGTH, verifyPassword } from '@/db/admin-accounts';
import { getDb } from '@/db/client';
import { adminSessions, adminUsers, auditLog } from '@/db/schema';
import { consumeRateLimits, RATE_LIMITS } from '../rate-limit';
import { createSession } from './auth';

// Admin sign-in (Milestone 4): email and password, rate limited per address
// and per email, and an account locks for a while after LOCK_AFTER wrong
// passwords in a row (15 minutes, doubling up to a day). Whatever went wrong
// (unknown email, wrong password, locked or deactivated account) the answer is
// the same, and takes as long, so it reveals nothing about which accounts exist.

export const LOCK_AFTER = 5;
const FIRST_LOCK_MS = 15 * 60 * 1000;
const LONGEST_LOCK_MS = 24 * 60 * 60 * 1000;

/** How long an account locks after `failures` wrong passwords in a row (0: not locked). */
export function lockDurationMs(failures: number): number {
  if (failures < LOCK_AFTER) return 0;
  return Math.min(FIRST_LOCK_MS * 2 ** (failures - LOCK_AFTER), LONGEST_LOCK_MS);
}

const loginInput = z.object({
  email: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});

export type LoginResult =
  | { status: 'signed_in'; token: string; mustChangePassword: boolean }
  /** Unknown email, wrong password, or a locked or deactivated account: one answer for all. */
  | { status: 'refused' }
  | { status: 'invalid' }
  | { status: 'rate_limited'; retryAfterSeconds: number };

export async function login(
  input: unknown,
  context: { clientKey: string; now?: Date },
): Promise<LoginResult> {
  const parsed = loginInput.safeParse(input);
  if (!parsed.success) return { status: 'invalid' };
  const now = context.now ?? new Date();
  const email = normalizeEmail(parsed.data.email);

  const limit = await consumeRateLimits(
    [
      { rule: RATE_LIMITS.adminLoginPerAddress, identifier: context.clientKey },
      { rule: RATE_LIMITS.adminLoginPerEmail, identifier: email },
    ],
    now,
  );
  if (!limit.allowed) return { status: 'rate_limited', retryAfterSeconds: limit.retryAfterSeconds };

  const db = getDb();
  const [user] = await db
    .select({
      id: adminUsers.id,
      passwordHash: adminUsers.passwordHash,
      isActive: adminUsers.isActive,
      lockedUntil: adminUsers.lockedUntil,
      mustChangePassword: adminUsers.mustChangePassword,
    })
    .from(adminUsers)
    .where(eq(adminUsers.email, email))
    .limit(1);

  // Checked even for an unknown email or a locked account: every answer takes as long.
  const matches = await verifyPassword(parsed.data.password, user?.passwordHash ?? (await dummyPasswordHash()));
  if (!user || !user.isActive) return { status: 'refused' };
  if (user.lockedUntil && user.lockedUntil.getTime() > now.getTime()) return { status: 'refused' };

  if (!matches) {
    // One statement, so two wrong passwords at once both count.
    const [updated] = await db
      .update(adminUsers)
      .set({ failedLoginCount: sql`${adminUsers.failedLoginCount} + 1` })
      .where(eq(adminUsers.id, user.id))
      .returning({ failedLoginCount: adminUsers.failedLoginCount });
    const lockMs = lockDurationMs(updated.failedLoginCount);
    if (lockMs > 0) {
      const lockedUntil = new Date(now.getTime() + lockMs);
      await db.transaction(async (tx) => {
        await tx.update(adminUsers).set({ lockedUntil }).where(eq(adminUsers.id, user.id));
        await tx.insert(auditLog).values({
          actorType: 'system',
          actorId: null,
          action: 'admin.locked',
          entityType: 'admin_user',
          entityId: String(user.id),
          before: null,
          after: { failedLogins: updated.failedLoginCount, lockedUntil: lockedUntil.toISOString() },
        });
      });
    }
    return { status: 'refused' };
  }

  await db
    .update(adminUsers)
    .set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: now })
    .where(eq(adminUsers.id, user.id));
  // Ended sessions are deleted now and then, here rather than in a job.
  if (Math.random() < 0.1) await db.delete(adminSessions).where(lt(adminSessions.expiresAt, now));
  const token = await createSession(user.id, now, db);
  return { status: 'signed_in', token, mustChangePassword: user.mustChangePassword };
}
