// Admin passwords and accounts (Milestone 4), shared by the app
// (src/server/admin/) and the admin CLI (src/db/admin-cli.ts). Node runs the
// CLI's TypeScript as is, so imports here are relative with an extension, and
// nothing here may import `server-only`.
//
// Passwords are hashed with argon2id, Node's own (node:crypto, Node 24.7+), with
// OWASP's settings: 19 MiB of memory, 2 passes, 1 lane. The stored text says
// which settings made it, so they can be raised later without breaking old hashes.
import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { and, eq, ne, sql } from 'drizzle-orm';
import type { NeonDatabase } from 'drizzle-orm/neon-serverless';
import * as schema from './schema/index.ts';

type Db = NeonDatabase<typeof schema>;
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export const PASSWORD_MIN_LENGTH = 12;
/** argon2 hashes any length, but a very long password only costs the server time. */
export const PASSWORD_MAX_LENGTH = 200;

export type PasswordProblem = 'too_short' | 'too_long' | 'same_as_email';

/** What is wrong with a new password, or null. Long passphrases beat symbol rules. */
export function passwordProblem(password: string, email: string): PasswordProblem | null {
  if (password.length < PASSWORD_MIN_LENGTH) return 'too_short';
  if (password.length > PASSWORD_MAX_LENGTH) return 'too_long';
  if (password.trim().toLowerCase() === email.trim().toLowerCase()) return 'same_as_email';
  return null;
}

const ARGON2 = { memory: 19_456, passes: 2, parallelism: 1, tagLength: 32 } as const;

function argon2id(
  password: string,
  salt: Buffer,
  settings: { memory: number; passes: number; parallelism: number; tagLength: number },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2('argon2id', { message: password, nonce: salt, ...settings }, (error, hash) =>
      error ? reject(error) : resolve(hash),
    );
  });
}

/** `$argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>` (base64, no padding). */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await argon2id(password, salt, ARGON2);
  const b64 = (buffer: Buffer) => buffer.toString('base64').replace(/=+$/, '');
  return `$argon2id$v=19$m=${ARGON2.memory},t=${ARGON2.passes},p=${ARGON2.parallelism}$${b64(salt)}$${b64(hash)}`;
}

const STORED = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

/** True when `password` matches the stored hash (compared in constant time). */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const match = STORED.exec(stored);
  if (!match || password.length > PASSWORD_MAX_LENGTH) return false;
  const [, memory, passes, parallelism, salt, hash] = match;
  const expected = Buffer.from(hash, 'base64');
  const actual = await argon2id(password, Buffer.from(salt, 'base64'), {
    memory: Number(memory),
    passes: Number(passes),
    parallelism: Number(parallelism),
    tagLength: expected.length,
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * A hash of a random password, checked when no account has the email given,
 * so a wrong email takes as long as a wrong password and reveals nothing.
 */
let dummyHash: Promise<string> | undefined;
export function dummyPasswordHash(): Promise<string> {
  dummyHash ??= hashPassword(randomBytes(24).toString('base64url'));
  return dummyHash;
}

/** Emails are compared lower-cased and trimmed. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** A reasonable email: something@something.something, at most 254 characters. */
export function isEmail(email: string): boolean {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export type AuditActor = { actorType: 'admin' | 'system'; actorId: string | null };

/** What an admin account looks like in the audit log: never its password or hash. */
export function adminAuditView(user: { email: string; name: string; role: string; isActive: boolean }) {
  return { email: user.email, name: user.name, role: user.role, isActive: user.isActive };
}

/** Ends every session of an admin (password, role or access changed). */
export async function endSessionsOf(tx: Tx | Db, adminId: number): Promise<void> {
  await tx.delete(schema.adminSessions).where(eq(schema.adminSessions.adminId, adminId));
}

/** Counts the active owners other than `exceptId` (never remove the last one). */
export async function otherActiveOwners(tx: Tx, exceptId: number): Promise<number> {
  const [row] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(schema.adminUsers)
    .where(
      and(
        eq(schema.adminUsers.role, 'owner'),
        eq(schema.adminUsers.isActive, true),
        ne(schema.adminUsers.id, exceptId),
      ),
    );
  return row.count;
}

export type CreateOwnerResult = { status: 'created'; id: number } | { status: 'owner_exists' } | { status: 'email_taken' };

/**
 * Creates the first owner (the CLI's create-owner), only while there is no
 * owner yet: later owners are added by an owner in the admin. The check and
 * the insert run under a table lock, so two runs can't both create one.
 */
export async function createFirstOwner(
  db: Db,
  { email, name, password }: { email: string; name: string; password: string },
): Promise<CreateOwnerResult> {
  const passwordHash = await hashPassword(password);
  return db.transaction(async (tx) => {
    await tx.execute(sql`LOCK TABLE ${schema.adminUsers} IN SHARE ROW EXCLUSIVE MODE`);
    const [owner] = await tx
      .select({ id: schema.adminUsers.id })
      .from(schema.adminUsers)
      .where(eq(schema.adminUsers.role, 'owner'))
      .limit(1);
    if (owner) return { status: 'owner_exists' } as const;
    const [taken] = await tx
      .select({ id: schema.adminUsers.id })
      .from(schema.adminUsers)
      .where(eq(schema.adminUsers.email, email))
      .limit(1);
    if (taken) return { status: 'email_taken' } as const;
    const [created] = await tx
      .insert(schema.adminUsers)
      .values({ email, name, passwordHash, role: 'owner' })
      .returning({ id: schema.adminUsers.id });
    await tx.insert(schema.auditLog).values({
      actorType: 'system',
      actorId: null,
      action: 'admin.created',
      entityType: 'admin_user',
      entityId: String(created.id),
      before: null,
      after: adminAuditView({ email, name, role: 'owner', isActive: true }),
    });
    return { status: 'created', id: created.id } as const;
  });
}
