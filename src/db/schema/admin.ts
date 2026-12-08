import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, pgEnum, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { timestamps } from './columns.ts';

// Admin accounts and their sessions (Milestone 4). Passwords are stored only
// as argon2id hashes (src/server/admin/password.ts), sessions only as the
// SHA-256 hash of the random token in the admin's cookie, so a copy of the
// database lets no one sign in.

/** owner: everything, including admins; staff: orders and stock (src/server/admin/permissions.ts). */
export const adminRoleEnum = pgEnum('admin_role', ['owner', 'staff']);

export const adminUsers = pgTable(
  'admin_users',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    /** Lower-cased and trimmed (src/server/admin/users.ts). */
    email: text('email').notNull(),
    name: text('name').notNull(),
    /** argon2id, e.g. `$argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>`. */
    passwordHash: text('password_hash').notNull(),
    role: adminRoleEnum('role').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    /** Wrong passwords in a row; a right one sets it back to 0. */
    failedLoginCount: integer('failed_login_count').notNull().default(0),
    /** Locked after too many wrong passwords in a row, until this time. */
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    /** Set when an owner or the CLI gives a new password: the admin chooses their own at the next login. */
    mustChangePassword: boolean('must_change_password').notNull().default(false),
    passwordChangedAt: timestamp('password_changed_at', { withTimezone: true }).notNull().defaultNow(),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('admin_users_email_unique').on(t.email),
    check('admin_users_email_lower', sql`${t.email} = lower(trim(${t.email})) AND ${t.email} LIKE '%_@_%'`),
    check('admin_users_name_not_blank', sql`length(trim(${t.name})) > 0`),
    check('admin_users_failed_login_count', sql`${t.failedLoginCount} >= 0`),
  ],
);

export const adminSessions = pgTable(
  'admin_sessions',
  {
    /** SHA-256 (hex) of the cookie's random token; the token itself is never stored. */
    tokenHash: text('token_hash').primaryKey(),
    adminId: integer('admin_id')
      .notNull()
      .references(() => adminUsers.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /** Ends the session after a while without use (ADMIN_SESSION_IDLE_MS). */
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    /** Ends the session however much it is used (ADMIN_SESSION_MAX_MS). */
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('admin_sessions_admin_id_idx').on(t.adminId), index('admin_sessions_expires_at_idx').on(t.expiresAt)],
);
