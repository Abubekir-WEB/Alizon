'use server';

import { createAdminUser, resetAdminPassword, type SaveAdminUserResult, updateAdminUser } from '@/server/admin/users';
import { formLocale, formText } from '../request';
import { adminRedirect, attemptAdminWork, fieldErrorQuery } from './session';

// The owner's forms on the Admins page (src/server/admin/users.ts decides and
// checks the role). Each answers with the page again, with codes in its
// address: `done` after a change, otherwise `form` (which form the problem is
// about) and `problem` or `error_<field>` codes.

type Answer = SaveAdminUserResult | { status: 'failed' };

function answerQuery(result: Answer, form: string, done: string): Record<string, string> {
  switch (result.status) {
    case 'saved':
      return { done };
    case 'invalid':
      return { form, ...fieldErrorQuery(result.fieldErrors) };
    default:
      return { form, problem: result.status };
  }
}

export async function createAdminAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const result = await attemptAdminWork(locale, 'createAdminAction', (context) =>
    createAdminUser(
      {
        email: formText(formData, 'email'),
        name: formText(formData, 'name'),
        password: formText(formData, 'password'),
        role: formText(formData, 'role'),
      },
      context,
    ),
  );
  adminRedirect(locale, '/admin/users', answerQuery(result, 'new', 'created'));
}

export async function updateAdminAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const id = formText(formData, 'id');
  const result = await attemptAdminWork(locale, 'updateAdminAction', (context) =>
    updateAdminUser(
      {
        id,
        name: formText(formData, 'name'),
        role: formText(formData, 'role'),
        isActive: formText(formData, 'active') === 'on',
      },
      context,
    ),
  );
  adminRedirect(locale, '/admin/users', answerQuery(result, `edit-${id}`, 'saved'));
}

export async function resetAdminPasswordAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const id = formText(formData, 'id');
  const result = await attemptAdminWork(locale, 'resetAdminPasswordAction', (context) =>
    resetAdminPassword({ id, password: formText(formData, 'password') }, context),
  );
  adminRedirect(locale, '/admin/users', answerQuery(result, `reset-${id}`, 'reset'));
}
