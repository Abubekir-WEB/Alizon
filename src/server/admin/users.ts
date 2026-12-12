import 'server-only';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  adminAuditView,
  endSessionsOf,
  hashPassword,
  isEmail,
  normalizeEmail,
  otherActiveOwners,
  PASSWORD_MAX_LENGTH,
  type PasswordProblem,
  passwordProblem,
  verifyPassword,
} from '@/db/admin-accounts';
import { getDb } from '@/db/client';
import { adminUsers } from '@/db/schema';
import { writeAudit } from '../audit';
import { type AdminContext, adminActor, authorize, createSession } from './auth';
import type { AdminRole } from './permissions';

// Admin accounts (Milestone 4): the owner adds admins, changes their role or
// name, resets their password and deactivates them; every admin changes their
// own password. The last active owner can never be demoted or deactivated.
// Password changes and resets end the account's sessions. The audit log gets
// every change, never a password or its hash.

export type AdminUserRow = {
  id: number;
  email: string;
  name: string;
  role: AdminRole;
  isActive: boolean;
  locked: boolean;
  lastLoginAt: Date | null;
};

export async function listAdminUsers(_input: Record<string, never>, context: AdminContext): Promise<AdminUserRow[]> {
  await authorize(context, 'users.manage');
  const now = context.now ?? new Date();
  const rows = await getDb()
    .select({
      id: adminUsers.id,
      email: adminUsers.email,
      name: adminUsers.name,
      role: adminUsers.role,
      isActive: adminUsers.isActive,
      lockedUntil: adminUsers.lockedUntil,
      lastLoginAt: adminUsers.lastLoginAt,
    })
    .from(adminUsers)
    .orderBy(asc(adminUsers.name), asc(adminUsers.id));
  return rows.map(({ lockedUntil, ...row }) => ({
    ...row,
    locked: lockedUntil !== null && lockedUntil.getTime() > now.getTime(),
  }));
}

export type AdminUserField = 'email' | 'name' | 'password' | 'role';
export type AdminUserProblem = 'required' | 'email_invalid' | 'email_taken' | 'too_long' | PasswordProblem;

export type SaveAdminUserResult =
  | { status: 'saved'; id: number }
  | { status: 'invalid'; fieldErrors: Partial<Record<AdminUserField, AdminUserProblem>> }
  | { status: 'not_found' }
  /** The change would leave no active owner. */
  | { status: 'last_owner' };

const roleSchema = z.enum(['owner', 'staff']);

/**
 * Adds an admin with a first password the owner gives them; they choose their
 * own at their first sign-in.
 */
export async function createAdminUser(input: unknown, context: AdminContext): Promise<SaveAdminUserResult> {
  const owner = await authorize(context, 'users.manage');
  const parsed = z
    .object({ email: z.string(), name: z.string(), password: z.string(), role: z.string() })
    .safeParse(input);
  if (!parsed.success) return { status: 'invalid', fieldErrors: { email: 'required' } };
  const email = normalizeEmail(parsed.data.email);
  const name = parsed.data.name.trim();
  const fieldErrors: Partial<Record<AdminUserField, AdminUserProblem>> = {};
  if (!email) fieldErrors.email = 'required';
  else if (!isEmail(email)) fieldErrors.email = 'email_invalid';
  if (!name) fieldErrors.name = 'required';
  else if (name.length > 100) fieldErrors.name = 'too_long';
  const passwordError = passwordProblem(parsed.data.password, email);
  if (passwordError) fieldErrors.password = passwordError;
  const role = roleSchema.safeParse(parsed.data.role);
  if (!role.success) fieldErrors.role = 'required';
  if (Object.keys(fieldErrors).length > 0 || !role.success) return { status: 'invalid', fieldErrors };

  const passwordHash = await hashPassword(parsed.data.password);
  return getDb().transaction(async (tx) => {
    const [taken] = await tx.select({ id: adminUsers.id }).from(adminUsers).where(eq(adminUsers.email, email)).limit(1);
    if (taken) return { status: 'invalid', fieldErrors: { email: 'email_taken' } } as const;
    const values = { email, name, passwordHash, role: role.data, mustChangePassword: true };
    const [created] = await tx.insert(adminUsers).values(values).returning({ id: adminUsers.id });
    await writeAudit(tx, [
      {
        ...adminActor(owner),
        action: 'admin.created',
        entityType: 'admin_user',
        entityId: String(created.id),
        before: null,
        after: adminAuditView({ ...values, isActive: true }),
      },
    ]);
    return { status: 'saved', id: created.id } as const;
  });
}

/** Changes an admin's name, role or access (active). Their sessions end when role or access changes. */
export async function updateAdminUser(input: unknown, context: AdminContext): Promise<SaveAdminUserResult> {
  const owner = await authorize(context, 'users.manage');
  const parsed = z
    .object({ id: z.coerce.number().int().positive(), name: z.string(), role: z.string(), isActive: z.boolean() })
    .safeParse(input);
  if (!parsed.success) return { status: 'not_found' };
  const name = parsed.data.name.trim();
  if (!name) return { status: 'invalid', fieldErrors: { name: 'required' } };
  if (name.length > 100) return { status: 'invalid', fieldErrors: { name: 'too_long' } };
  const role = roleSchema.safeParse(parsed.data.role);
  if (!role.success) return { status: 'invalid', fieldErrors: { role: 'required' } };

  return getDb().transaction(async (tx) => {
    const [user] = await tx.select().from(adminUsers).where(eq(adminUsers.id, parsed.data.id)).for('update');
    if (!user) return { status: 'not_found' } as const;
    const losesOwner = user.role === 'owner' && user.isActive && (role.data !== 'owner' || !parsed.data.isActive);
    if (losesOwner && (await otherActiveOwners(tx, user.id)) === 0) return { status: 'last_owner' } as const;
    const after = { name, role: role.data, isActive: parsed.data.isActive };
    await tx.update(adminUsers).set(after).where(eq(adminUsers.id, user.id));
    if (user.role !== after.role || user.isActive !== after.isActive) await endSessionsOf(tx, user.id);
    await writeAudit(tx, [
      {
        ...adminActor(owner),
        action: 'admin.updated',
        entityType: 'admin_user',
        entityId: String(user.id),
        before: adminAuditView(user),
        after: adminAuditView({ ...user, ...after }),
      },
    ]);
    return { status: 'saved', id: user.id } as const;
  });
}

/**
 * Gives an admin a new password from the owner (forgotten password, no email
 * service): their sessions end, a lock is lifted, and they choose their own
 * password at their next sign-in.
 */
export async function resetAdminPassword(input: unknown, context: AdminContext): Promise<SaveAdminUserResult> {
  const owner = await authorize(context, 'users.manage');
  const parsed = z.object({ id: z.coerce.number().int().positive(), password: z.string() }).safeParse(input);
  if (!parsed.success) return { status: 'not_found' };
  const db = getDb();
  const [user] = await db.select({ email: adminUsers.email }).from(adminUsers).where(eq(adminUsers.id, parsed.data.id));
  if (!user) return { status: 'not_found' };
  const problem = passwordProblem(parsed.data.password, user.email);
  if (problem) return { status: 'invalid', fieldErrors: { password: problem } };
  const passwordHash = await hashPassword(parsed.data.password);
  return db.transaction(async (tx) => {
    await tx
      .update(adminUsers)
      .set({
        passwordHash,
        mustChangePassword: true,
        passwordChangedAt: context.now ?? new Date(),
        failedLoginCount: 0,
        lockedUntil: null,
      })
      .where(eq(adminUsers.id, parsed.data.id));
    await endSessionsOf(tx, parsed.data.id);
    await writeAudit(tx, [
      {
        ...adminActor(owner),
        action: 'admin.password_reset',
        entityType: 'admin_user',
        entityId: String(parsed.data.id),
        before: null,
        after: { mustChangePassword: true },
      },
    ]);
    return { status: 'saved', id: parsed.data.id } as const;
  });
}

export type ChangePasswordResult =
  | { status: 'changed'; token: string }
  | { status: 'invalid'; fieldErrors: Partial<Record<'current' | 'password', PasswordProblem | 'required' | 'wrong'>> };

/**
 * An admin changes their own password, giving the current one. All their
 * sessions end and a new one starts (the token for the cookie).
 */
export async function changeOwnPassword(input: unknown, context: AdminContext): Promise<ChangePasswordResult> {
  const admin = await authorize(context, 'account.self');
  const parsed = z
    .object({ current: z.string().max(PASSWORD_MAX_LENGTH), password: z.string() })
    .safeParse(input);
  if (!parsed.success) return { status: 'invalid', fieldErrors: { current: 'required' } };
  const now = context.now ?? new Date();
  const db = getDb();
  const [user] = await db.select({ passwordHash: adminUsers.passwordHash }).from(adminUsers).where(eq(adminUsers.id, admin.id));
  if (!parsed.data.current) return { status: 'invalid', fieldErrors: { current: 'required' } };
  if (!(await verifyPassword(parsed.data.current, user.passwordHash))) {
    return { status: 'invalid', fieldErrors: { current: 'wrong' } };
  }
  const problem = passwordProblem(parsed.data.password, admin.email);
  if (problem) return { status: 'invalid', fieldErrors: { password: problem } };
  const passwordHash = await hashPassword(parsed.data.password);
  await db.transaction(async (tx) => {
    await tx
      .update(adminUsers)
      .set({ passwordHash, mustChangePassword: false, passwordChangedAt: now })
      .where(eq(adminUsers.id, admin.id));
    await endSessionsOf(tx, admin.id);
    await writeAudit(tx, [
      {
        ...adminActor(admin),
        action: 'admin.password_changed',
        entityType: 'admin_user',
        entityId: String(admin.id),
        before: null,
        after: null,
      },
    ]);
  });
  return { status: 'changed', token: await createSession(admin.id, now, db) };
}
