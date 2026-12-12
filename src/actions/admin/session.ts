import 'server-only';
import { cookies } from 'next/headers';
import { unstable_rethrow } from 'next/navigation';
import { connection } from 'next/server';
import type { Locale } from 'next-intl';
import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import {
  type Admin,
  ADMIN_SESSION_MAX_MS,
  type AdminContext,
  AdminAuthError,
  authorize,
  currentAdmin,
} from '@/server/admin/auth';
import type { Permission } from '@/server/admin/permissions';
import { logError } from '@/server/log-error';

// The admin's session cookie and what admin actions and pages pass to the
// functions in src/server/admin/ (which decide access, see authorize()).
//
// The cookie: HttpOnly (no script can read it), SameSite=Lax (not sent with
// another site's forms or requests; Server Actions also refuse requests from
// another origin), Secure and with the __Host- prefix in production (HTTPS
// only, this host only, path /). Browsers refuse Secure cookies over plain
// http, except on localhost; dev keeps a plain name so the admin also works
// from a phone on the local network.

const secure = process.env.NODE_ENV === 'production';
export const ADMIN_COOKIE = secure ? '__Host-alizon_admin' : 'alizon_admin';

export async function readAdminSession(): Promise<string | undefined> {
  return (await cookies()).get(ADMIN_COOKIE)?.value;
}

/** What admin server functions get: the session token (checked there). */
export async function adminContext(): Promise<AdminContext> {
  return { session: await readAdminSession() };
}

/** Starts the admin's session in this browser (after sign-in or a password change). */
export async function writeAdminSession(token: string): Promise<void> {
  (await cookies()).set(ADMIN_COOKIE, token, {
    path: '/',
    maxAge: ADMIN_SESSION_MAX_MS / 1000,
    sameSite: 'lax',
    secure,
    httpOnly: true,
  });
}

export async function clearAdminSession(): Promise<void> {
  (await cookies()).set(ADMIN_COOKIE, '', { path: '/', maxAge: 0, sameSite: 'lax', secure, httpOnly: true });
}

/**
 * Where an admin goes when access is refused: the sign-in page, the page to
 * choose a new password, or the dashboard with a "no access" message.
 */
export function refusalPath(error: AdminAuthError): string {
  switch (error.problem) {
    case 'unauthenticated':
      return '/admin/login';
    case 'must_change_password':
      return '/admin/account';
    case 'forbidden':
      return '/admin?denied=1';
  }
}

/**
 * Runs an admin action's work; a refusal (signed out, wrong role) opens the
 * page that explains it instead. Everything else is the caller's.
 */
export async function withAdminAccess<T>(locale: Locale, work: (context: AdminContext) => Promise<T>): Promise<T> {
  try {
    return await work(await adminContext());
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof AdminAuthError) {
      if (error.problem === 'unauthenticated') await clearAdminSession();
      redirect({ href: refusalPath(error), locale });
    }
    throw error;
  }
}

/**
 * withAdminAccess() for a form's action: an unexpected error (the database
 * unreachable) is logged and answered with { status: 'failed' }, so the page
 * can say nothing was saved instead of showing the error page.
 */
export async function attemptAdminWork<T>(
  locale: Locale,
  where: string,
  work: (context: AdminContext) => Promise<T>,
): Promise<T | { status: 'failed' }> {
  try {
    return await withAdminAccess(locale, work);
  } catch (error) {
    unstable_rethrow(error);
    logError(where, error);
    return { status: 'failed' };
  }
}

/** A form's field errors as address codes: { email: 'email_taken' } → { error_email: 'email_taken' }. */
export function fieldErrorQuery(fieldErrors: Partial<Record<string, string>>): Record<string, string> {
  const query: Record<string, string> = {};
  for (const [field, problem] of Object.entries(fieldErrors)) if (problem) query[`error_${field}`] = problem;
  return query;
}

/** Opens an admin page again with codes in its address (post/redirect/get, see isPlainFormPost). */
export function adminRedirect(locale: Locale, pathname: string, query: Record<string, string> = {}): never {
  return redirect({ href: { pathname, query }, locale });
}

/**
 * For admin pages: the signed-in admin if their role allows `permission`;
 * otherwise opens the page that explains the refusal (sign-in, new password,
 * "no access"). The page still shows only what this admin's server functions
 * return; this only picks the page.
 */
export async function requireAdmin(permission: Permission): Promise<Admin> {
  // The database is read per request, never in a link prefetch (CLAUDE.md).
  await connection();
  const locale = await getLocale();
  try {
    return await authorize(await adminContext(), permission);
  } catch (error) {
    if (error instanceof AdminAuthError) redirect({ href: refusalPath(error), locale });
    throw error;
  }
}

/** The signed-in admin, or null (the sign-in page). */
export async function signedInAdmin(): Promise<Admin | null> {
  await connection();
  return currentAdmin(await adminContext());
}
