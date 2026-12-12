import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createFirstOwner } from '@/db/admin-accounts';
import { applyMigrations } from '@/db/apply-migrations';
import { closeDb, getDb } from '@/db/client';
import {
  adminSessions,
  adminUsers,
  auditLog,
  bankTransferPayments,
  rateLimits,
  stockAdjustments,
} from '@/db/schema';
import { ADMIN_SESSION_IDLE_MS, ADMIN_SESSION_MAX_MS, authorize, currentAdmin, endSession } from './auth';
import { login } from './login';
import { changeOwnPassword, createAdminUser, listAdminUsers, resetAdminPassword, updateAdminUser } from './users';

// Admin sign-in, sessions and accounts against the Neon "test" branch only
// (DATABASE_URL_TEST; vitest.config.mts maps it to DATABASE_URL). Skipped
// when it is not set. Starts with no admins: this branch is for tests only.
const testDatabaseUrl = process.env.DATABASE_URL ?? '';

const OWNER = { email: 'owner@example.com', name: 'Test Owner', password: 'owner pass phrase one' };
const MINUTE = 60_000;

const at = (base: Date, ms: number) => new Date(base.getTime() + ms);
/** A fresh client address, so one test's sign-ins never count against another's limit. */
const clientKey = () => `test-${randomUUID()}`;

/**
 * Forgets earlier sign-in attempts: these tests sign the same admins in more
 * often than the per-email limit allows (its own test checks the limit).
 */
async function forgetSignInAttempts() {
  await getDb().delete(rateLimits).where(inArray(rateLimits.bucket, ['admin-login-ip', 'admin-login-email']));
}

async function signIn(email: string, password: string, now = new Date()) {
  await forgetSignInAttempts();
  const result = await login({ email, password }, { clientKey: clientKey(), now });
  if (result.status !== 'signed_in') throw new Error(`sign-in refused: ${result.status}`);
  return result;
}

async function userByEmail(email: string) {
  const [user] = await getDb().select().from(adminUsers).where(eq(adminUsers.email, email));
  return user;
}

describe.skipIf(!testDatabaseUrl)('admin sign-in, sessions and accounts (test database)', { timeout: 120_000 }, () => {
  let ownerId: number;

  beforeAll(async () => {
    vi.stubEnv('APP_SECRET', 'test-only-secret-for-vitest-0123456789abcdef');
    vi.stubEnv('RATE_LIMIT_MULTIPLIER', '1');
    await applyMigrations(testDatabaseUrl);
    const db = getDb();
    await db.delete(bankTransferPayments);
    await db.delete(stockAdjustments);
    await db.delete(adminSessions);
    await db.delete(adminUsers);
  }, 180_000);

  afterAll(async () => {
    await forgetSignInAttempts();
    await closeDb();
    vi.unstubAllEnvs();
  });

  it('creates the first owner once, from the command line', async () => {
    const created = await createFirstOwner(getDb(), OWNER);
    expect(created.status).toBe('created');
    if (created.status === 'created') ownerId = created.id;
    expect(await createFirstOwner(getDb(), { ...OWNER, email: 'second@example.com' })).toEqual({ status: 'owner_exists' });
    expect(await userByEmail('second@example.com')).toBeUndefined();
  });

  it('signs the owner in and knows them by the cookie token', async () => {
    const { token, mustChangePassword } = await signIn(' Owner@Example.com ', OWNER.password);
    expect(mustChangePassword).toBe(false);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await currentAdmin({ session: token })).toMatchObject({ id: ownerId, role: 'owner', email: OWNER.email });
    // The database keeps only a hash of the token.
    const stored = await getDb().select({ tokenHash: adminSessions.tokenHash }).from(adminSessions);
    expect(stored.map((row) => row.tokenHash)).not.toContain(token);
    await endSession(token);
    expect(await currentAdmin({ session: token })).toBeNull();
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const wrong = await login({ email: OWNER.email, password: 'not the password' }, { clientKey: clientKey() });
    const unknown = await login({ email: 'nobody@example.com', password: OWNER.password }, { clientKey: clientKey() });
    expect(wrong).toEqual({ status: 'refused' });
    expect(unknown).toEqual({ status: 'refused' });
    expect(await login({ email: '', password: '' }, { clientKey: clientKey() })).toEqual({ status: 'invalid' });
    await getDb().update(adminUsers).set({ failedLoginCount: 0 }).where(eq(adminUsers.id, ownerId));
  });

  it('locks the account after five wrong passwords, then lets the right one in again later', async () => {
    await forgetSignInAttempts();
    const start = new Date();
    for (let attempt = 0; attempt < 5; attempt++) {
      expect(await login({ email: OWNER.email, password: 'wrong password!' }, { clientKey: clientKey(), now: start })).toEqual({
        status: 'refused',
      });
    }
    const locked = await userByEmail(OWNER.email);
    expect(locked.lockedUntil?.getTime()).toBe(start.getTime() + 15 * MINUTE);
    // Locked: even the right password is refused, with the same answer.
    expect(
      await login({ email: OWNER.email, password: OWNER.password }, { clientKey: clientKey(), now: at(start, MINUTE) }),
    ).toEqual({ status: 'refused' });
    const lockEntries = await getDb()
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, 'admin.locked'));
    expect(lockEntries.some((entry) => entry.entityId === String(ownerId))).toBe(true);

    await signIn(OWNER.email, OWNER.password, at(start, 16 * MINUTE));
    expect(await userByEmail(OWNER.email)).toMatchObject({ failedLoginCount: 0, lockedUntil: null });
  });

  it('limits sign-in attempts per email', async () => {
    const email = `limited-${randomUUID()}@example.com`;
    const now = new Date();
    for (let attempt = 0; attempt < 10; attempt++) {
      expect((await login({ email, password: 'some password' }, { clientKey: clientKey(), now })).status).toBe('refused');
    }
    expect(await login({ email, password: 'some password' }, { clientKey: clientKey(), now })).toMatchObject({
      status: 'rate_limited',
    });
  });

  it('ends a session after two idle hours, and any session after twelve', async () => {
    const start = new Date();
    const idle = await signIn(OWNER.email, OWNER.password, start);
    expect(await currentAdmin({ session: idle.token, now: at(start, ADMIN_SESSION_IDLE_MS - MINUTE) })).not.toBeNull();
    // Used a minute before the idle limit: the idle time counts from then.
    expect(await currentAdmin({ session: idle.token, now: at(start, 2 * ADMIN_SESSION_IDLE_MS - 3 * MINUTE) })).not.toBeNull();
    expect(await currentAdmin({ session: idle.token, now: at(start, 4 * ADMIN_SESSION_IDLE_MS) })).toBeNull();

    const busy = await signIn(OWNER.email, OWNER.password, start);
    for (let hour = 1; hour < 12; hour++) {
      expect(await currentAdmin({ session: busy.token, now: at(start, hour * 60 * MINUTE) }), `hour ${hour}`).not.toBeNull();
    }
    expect(await currentAdmin({ session: busy.token, now: at(start, ADMIN_SESSION_MAX_MS + MINUTE) })).toBeNull();
    expect(await currentAdmin({ session: 'not-a-token' })).toBeNull();
    expect(await currentAdmin({ session: undefined })).toBeNull();
  });

  describe('accounts', () => {
    const STAFF = { email: 'staff@example.com', name: 'Test Staff', password: 'first staff password' };
    let owner: string;
    let staffId: number;

    beforeAll(async () => {
      owner = (await signIn(OWNER.email, OWNER.password)).token;
    });

    it('refuses everything without a valid session', async () => {
      await expect(listAdminUsers({}, { session: undefined })).rejects.toMatchObject({ problem: 'unauthenticated' });
      await expect(createAdminUser(STAFF, { session: 'x'.repeat(43) })).rejects.toMatchObject({
        problem: 'unauthenticated',
      });
    });

    it('lets the owner add staff, who must choose their own password first', async () => {
      const created = await createAdminUser({ ...STAFF, role: 'staff' }, { session: owner });
      expect(created.status).toBe('saved');
      if (created.status === 'saved') staffId = created.id;
      expect(await createAdminUser({ ...STAFF, role: 'staff' }, { session: owner })).toEqual({
        status: 'invalid',
        fieldErrors: { email: 'email_taken' },
      });
      expect(
        await createAdminUser({ email: 'bad', name: '', password: 'short', role: 'boss' }, { session: owner }),
      ).toEqual({
        status: 'invalid',
        fieldErrors: { email: 'email_invalid', name: 'required', password: 'too_short', role: 'required' },
      });

      const first = await signIn(STAFF.email, STAFF.password);
      expect(first.mustChangePassword).toBe(true);
      await expect(authorize({ session: first.token }, 'orders.view')).rejects.toMatchObject({
        problem: 'must_change_password',
      });
      expect(await changeOwnPassword({ current: 'wrong', password: 'staff own password' }, { session: first.token })).toEqual({
        status: 'invalid',
        fieldErrors: { current: 'wrong' },
      });
      const changed = await changeOwnPassword(
        { current: STAFF.password, password: 'staff own password' },
        { session: first.token },
      );
      expect(changed.status).toBe('changed');
      // The change ended the old session; the new token works.
      expect(await currentAdmin({ session: first.token })).toBeNull();
      if (changed.status === 'changed') {
        expect(await authorize({ session: changed.token }, 'orders.markPaid')).toMatchObject({ id: staffId, role: 'staff' });
      }
    });

    it('refuses staff the owner functions', async () => {
      const staff = (await signIn(STAFF.email, 'staff own password')).token;
      await expect(listAdminUsers({}, { session: staff })).rejects.toMatchObject({ problem: 'forbidden' });
      await expect(
        createAdminUser({ email: 'sneaky@example.com', name: 'Sneaky', password: 'sneaky password', role: 'owner' }, { session: staff }),
      ).rejects.toMatchObject({ problem: 'forbidden' });
      await expect(
        updateAdminUser({ id: staffId, name: STAFF.name, role: 'owner', isActive: true }, { session: staff }),
      ).rejects.toMatchObject({ problem: 'forbidden' });
      await expect(resetAdminPassword({ id: ownerId, password: 'taken over now' }, { session: staff })).rejects.toMatchObject({
        problem: 'forbidden',
      });
      expect(await userByEmail(STAFF.email)).toMatchObject({ role: 'staff' });
      expect(await userByEmail('sneaky@example.com')).toBeUndefined();
    });

    it('never removes the last owner who can sign in', async () => {
      expect(await updateAdminUser({ id: ownerId, name: OWNER.name, role: 'staff', isActive: true }, { session: owner })).toEqual({
        status: 'last_owner',
      });
      expect(await updateAdminUser({ id: ownerId, name: OWNER.name, role: 'owner', isActive: false }, { session: owner })).toEqual({
        status: 'last_owner',
      });
      expect(await userByEmail(OWNER.email)).toMatchObject({ role: 'owner', isActive: true });
    });

    it('ends the sessions of an admin who is deactivated or given a new password', async () => {
      const staff = (await signIn(STAFF.email, 'staff own password')).token;
      expect(await updateAdminUser({ id: staffId, name: STAFF.name, role: 'staff', isActive: false }, { session: owner })).toEqual({
        status: 'saved',
        id: staffId,
      });
      expect(await currentAdmin({ session: staff })).toBeNull();
      expect(await login({ email: STAFF.email, password: 'staff own password' }, { clientKey: clientKey() })).toEqual({
        status: 'refused',
      });

      await updateAdminUser({ id: staffId, name: STAFF.name, role: 'staff', isActive: true }, { session: owner });
      const again = (await signIn(STAFF.email, 'staff own password')).token;
      expect(await resetAdminPassword({ id: staffId, password: 'reset by the owner' }, { session: owner })).toEqual({
        status: 'saved',
        id: staffId,
      });
      expect(await currentAdmin({ session: again })).toBeNull();
      expect((await signIn(STAFF.email, 'reset by the owner')).mustChangePassword).toBe(true);
    });

    it('audits every account change without a password or its hash', async () => {
      const entries = await getDb().select().from(auditLog).where(eq(auditLog.entityType, 'admin_user'));
      const actions = entries.map((entry) => entry.action);
      for (const action of ['admin.created', 'admin.updated', 'admin.password_changed', 'admin.password_reset', 'admin.locked']) {
        expect(actions, action).toContain(action);
      }
      const text = JSON.stringify(entries);
      expect(text).not.toContain('$argon2');
      for (const password of [OWNER.password, STAFF.password, 'staff own password', 'reset by the owner']) {
        expect(text).not.toContain(password);
      }
      const created = entries.find((entry) => entry.action === 'admin.created' && entry.entityId === String(staffId));
      expect(created).toMatchObject({ actorType: 'admin', actorId: String(ownerId) });
    });
  });
});
