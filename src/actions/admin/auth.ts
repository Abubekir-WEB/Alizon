'use server';

import { unstable_rethrow } from 'next/navigation';
import { endSession } from '@/server/admin/auth';
import { login, type LoginResult } from '@/server/admin/login';
import { changeOwnPassword } from '@/server/admin/users';
import { logError } from '@/server/log-error';
import { clientAddress, formLocale, formText } from '../request';
import {
  adminRedirect,
  attemptAdminWork,
  clearAdminSession,
  fieldErrorQuery,
  readAdminSession,
  writeAdminSession,
} from './session';

// Admin sign-in, sign-out and password change: thin wrappers around
// src/server/admin/. Every form posts here with or without JavaScript, and
// every answer is a redirect to a page with codes in its address
// (post/redirect/get), never what was typed. Server Actions only accept POST
// from this site's own pages (Next.js compares Origin and Host), which with the
// SameSite cookie protects them from other sites' forms (CSRF).

export async function loginAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  let result: LoginResult | { status: 'failed' };
  try {
    result = await login(
      { email: formText(formData, 'email'), password: formText(formData, 'password') },
      { clientKey: await clientAddress() },
    );
  } catch (error) {
    unstable_rethrow(error);
    logError('loginAction', error);
    result = { status: 'failed' };
  }

  if (result.status === 'signed_in') {
    await writeAdminSession(result.token);
    adminRedirect(locale, result.mustChangePassword ? '/admin/account' : '/admin');
  }
  adminRedirect(
    locale,
    '/admin/login',
    result.status === 'rate_limited'
      ? { problem: 'rate_limited', minutes: String(Math.max(1, Math.ceil(result.retryAfterSeconds / 60))) }
      : { problem: result.status },
  );
}

export async function logoutAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  try {
    await endSession(await readAdminSession());
  } catch (error) {
    // The cookie goes anyway; the session ends by itself after ADMIN_SESSION_IDLE_MS.
    logError('logoutAction', error);
  }
  await clearAdminSession();
  adminRedirect(locale, '/admin/login', { done: 'signed_out' });
}

export async function changePasswordAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const result = await attemptAdminWork(locale, 'changePasswordAction', (context) =>
    changeOwnPassword({ current: formText(formData, 'current'), password: formText(formData, 'password') }, context),
  );
  if (result.status === 'changed') {
    // The password change ended every session, this one too; this browser gets a new one.
    await writeAdminSession(result.token);
    adminRedirect(locale, '/admin/account', { done: 'changed' });
  }
  adminRedirect(
    locale,
    '/admin/account',
    result.status === 'invalid' ? fieldErrorQuery(result.fieldErrors) : { problem: 'failed' },
  );
}
