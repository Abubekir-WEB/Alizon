// Admin accounts from the command line, against the database in DATABASE_URL
// (.env.local or the environment):
//   npm run admin -- create-owner     the first owner, from ADMIN_OWNER_EMAIL,
//                                     ADMIN_OWNER_NAME and ADMIN_OWNER_PASSWORD
//   npm run admin -- unlock <email>   lifts a lock after too many wrong passwords
//   npm run admin -- reset-password <email>
//                                     a new password from ADMIN_NEW_PASSWORD; the
//                                     admin chooses their own at the next sign-in
// Passwords come only from environment variables, never from arguments (they
// would stay in the shell's history) and are never printed. Node runs this
// file as is, so imports are relative with a `.ts` extension, and nothing here
// may import `server-only`.
import { existsSync } from 'node:fs';
import { Pool } from '@neondatabase/serverless';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/neon-serverless';
import {
  createFirstOwner,
  endSessionsOf,
  hashPassword,
  isEmail,
  normalizeEmail,
  passwordProblem,
} from './admin-accounts.ts';
import * as schema from './schema/index.ts';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

const COMMANDS = ['create-owner', 'unlock', 'reset-password'];
const [command = '', argument = ''] = process.argv.slice(2);

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

if (!COMMANDS.includes(command)) fail(`Usage: npm run admin -- <${COMMANDS.join(' | ')}> [email]`);
const url = process.env.DATABASE_URL;
if (!url) fail('DATABASE_URL is not set. Add it to .env.local (see .env.example).');

const pool = new Pool({ connectionString: url });
const db = drizzle({ client: pool, schema });
try {
  if (command === 'create-owner') {
    const email = normalizeEmail(process.env.ADMIN_OWNER_EMAIL ?? '');
    const name = (process.env.ADMIN_OWNER_NAME ?? '').trim() || 'Owner';
    const password = process.env.ADMIN_OWNER_PASSWORD ?? '';
    if (!isEmail(email)) fail('Set ADMIN_OWNER_EMAIL to the owner\'s email address.');
    const problem = passwordProblem(password, email);
    if (problem) fail(`ADMIN_OWNER_PASSWORD: ${problem.replaceAll('_', ' ')} (at least 12 characters, not the email).`);
    const result = await createFirstOwner(db, { email, name, password });
    if (result.status === 'owner_exists') fail('There is already an owner. Owners add other admins in the admin area.');
    if (result.status === 'email_taken') fail('An admin with that email exists already.');
    console.log(`Owner ${email} created. Remove ADMIN_OWNER_PASSWORD from the environment now.`);
  } else {
    const email = normalizeEmail(argument);
    const [user] = await db
      .select({ id: schema.adminUsers.id })
      .from(schema.adminUsers)
      .where(eq(schema.adminUsers.email, email));
    if (!user) fail('No admin has that email.');
    if (command === 'unlock') {
      await db.transaction(async (tx) => {
        await tx
          .update(schema.adminUsers)
          .set({ failedLoginCount: 0, lockedUntil: null })
          .where(eq(schema.adminUsers.id, user.id));
        await tx.insert(schema.auditLog).values({
          actorType: 'system',
          actorId: null,
          action: 'admin.unlocked',
          entityType: 'admin_user',
          entityId: String(user.id),
          before: null,
          after: null,
        });
      });
      console.log(`${email} can sign in again.`);
    } else {
      const password = process.env.ADMIN_NEW_PASSWORD ?? '';
      const problem = passwordProblem(password, email);
      if (problem) fail(`ADMIN_NEW_PASSWORD: ${problem.replaceAll('_', ' ')} (at least 12 characters, not the email).`);
      const passwordHash = await hashPassword(password);
      await db.transaction(async (tx) => {
        await tx
          .update(schema.adminUsers)
          .set({ passwordHash, mustChangePassword: true, failedLoginCount: 0, lockedUntil: null, passwordChangedAt: new Date() })
          .where(eq(schema.adminUsers.id, user.id));
        await endSessionsOf(tx, user.id);
        await tx.insert(schema.auditLog).values({
          actorType: 'system',
          actorId: null,
          action: 'admin.password_reset',
          entityType: 'admin_user',
          entityId: String(user.id),
          before: null,
          after: { mustChangePassword: true },
        });
      });
      console.log(`${email} has a new password and chooses their own at the next sign-in.`);
    }
  }
} finally {
  await pool.end();
}
