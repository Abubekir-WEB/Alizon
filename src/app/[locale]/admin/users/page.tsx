import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { adminContext, requireAdmin } from '@/actions/admin/session';
import { createAdminAction, resetAdminPasswordAction, updateAdminAction } from '@/actions/admin/users';
import { AdminHeader } from '@/components/admin/admin-header';
import { Field } from '@/components/admin/field';
import { Notice } from '@/components/admin/notice';
import { fieldProblem, problemValues, queryCode } from '@/components/admin/query';
import { SubmitButton } from '@/components/admin/submit-button';
import { PageMain } from '@/components/shop/page-main';
import { ChevronDownIcon } from '@/components/ui/icons';
import { inputField, outlineButton, primaryButton } from '@/components/ui/styles';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@/db/admin-accounts';
import { momentText } from '@/i18n/delivery-text';
import { localDate } from '@/lib/addis-time';
import { type AdminUserRow, listAdminUsers } from '@/server/admin/users';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Admin');
  return { title: t('users.title') };
}

const disclosure =
  'flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 font-semibold text-primary [&::-webkit-details-marker]:hidden';

/** The owner's list of admins: add one, change role or access, give a new password. */
export default async function AdminUsersPage({ searchParams }: PageProps<'/[locale]/admin/users'>) {
  const admin = await requireAdmin('users.manage');
  const locale = await getLocale();
  const t = await getTranslations('Admin');
  const delivery = await getTranslations('Delivery');
  const params = await searchParams;
  const users = await listAdminUsers({}, await adminContext());
  const done = queryCode(params, 'done', ['created', 'saved', 'reset']);
  const form = typeof params.form === 'string' ? params.form : undefined;
  const problem = queryCode(params, 'problem', ['failed', 'last_owner', 'not_found']);
  const today = localDate(new Date());
  const doneText = { created: t('users.created'), saved: t('users.saved'), reset: t('users.resetDone') };
  const problemText = {
    failed: t('problems.failed'),
    last_owner: t('users.lastOwner'),
    not_found: t('users.notFound'),
  };

  /** The problem with `field` if the address is about `formId`. */
  const error = (formId: string, field: string, kind: 'password' | 'other' = 'other') => {
    if (form !== formId) return undefined;
    const code = fieldProblem(params, field);
    return code && t(`problems.${code}`, problemValues(kind));
  };
  const formNotice = (formId: string) =>
    form === formId && problem ? <Notice tone="problem">{problemText[problem]}</Notice> : null;
  const hidden = <input type="hidden" name="locale" value={locale} />;

  return (
    <>
      <AdminHeader admin={admin} path="/admin/users" />
      <PageMain className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-container">{t('users.title')}</h1>
        <p className="text-on-surface-variant">{t('users.intro')}</p>
        {done && <Notice tone="done">{doneText[done]}</Notice>}

        <details open={form === 'new'} className="group rounded-md border border-outline-variant bg-surface px-4">
          <summary className={disclosure}>
            {t('users.add')}
            <ChevronDownIcon className="size-5 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <form action={createAdminAction} className="flex flex-col gap-4 pb-4">
            {hidden}
            {formNotice('new')}
            <Field id="new-name" name="name" label={t('users.name')} autoComplete="off" maxLength={100} required error={error('new', 'name')} />
            <Field
              id="new-email"
              name="email"
              type="email"
              label={t('users.email')}
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="none"
              maxLength={254}
              required
              error={error('new', 'email')}
            />
            <RoleSelect id="new-role" label={t('users.role')} owner={t('roles.owner')} staff={t('roles.staff')} value="staff" />
            <Field
              id="new-password"
              name="password"
              type="password"
              label={t('users.firstPassword')}
              hint={t('users.firstPasswordHint', { min: PASSWORD_MIN_LENGTH })}
              autoComplete="new-password"
              minLength={PASSWORD_MIN_LENGTH}
              maxLength={PASSWORD_MAX_LENGTH}
              required
              error={error('new', 'password', 'password')}
            />
            <SubmitButton className={primaryButton} sending={t('sending')}>
              {t('users.create')}
            </SubmitButton>
          </form>
        </details>

        <ul className="flex flex-col gap-3">
          {users.map((user) => (
            <li key={user.id} className="rounded-md border border-outline-variant bg-surface p-4">
              <UserSummary
                user={user}
                isYou={user.id === admin.id}
                labels={{
                  you: t('users.you'),
                  role: t(`roles.${user.role}`),
                  status: !user.isActive ? t('users.deactivated') : user.locked ? t('users.locked') : t('users.canSignIn'),
                  lastLogin: user.lastLoginAt
                    ? t('users.lastLogin', { time: momentText(delivery, locale, user.lastLoginAt, today) })
                    : t('users.neverSignedIn'),
                }}
              />
              {user.id !== admin.id && (
                <details
                  open={form === `edit-${user.id}` || form === `reset-${user.id}`}
                  className="group mt-2 border-t border-outline-variant"
                >
                  <summary className={disclosure}>
                    {t('users.change', { name: user.name })}
                    <ChevronDownIcon className="size-5 shrink-0 transition-transform group-open:rotate-180" />
                  </summary>
                  <form action={updateAdminAction} className="flex flex-col gap-4 pb-4">
                    {hidden}
                    <input type="hidden" name="id" value={user.id} />
                    {formNotice(`edit-${user.id}`)}
                    <Field
                      id={`name-${user.id}`}
                      name="name"
                      label={t('users.name')}
                      defaultValue={user.name}
                      autoComplete="off"
                      maxLength={100}
                      required
                      error={error(`edit-${user.id}`, 'name')}
                    />
                    <RoleSelect
                      id={`role-${user.id}`}
                      label={t('users.role')}
                      owner={t('roles.owner')}
                      staff={t('roles.staff')}
                      value={user.role}
                    />
                    <label className="flex min-h-12 items-center gap-3">
                      <input type="checkbox" name="active" defaultChecked={user.isActive} className="size-6 accent-primary" />
                      {t('users.canSignIn')}
                    </label>
                    <SubmitButton className={outlineButton} sending={t('sending')}>
                      {t('users.save')}
                    </SubmitButton>
                  </form>
                  <form action={resetAdminPasswordAction} className="flex flex-col gap-4 border-t border-outline-variant py-4">
                    {hidden}
                    <input type="hidden" name="id" value={user.id} />
                    {formNotice(`reset-${user.id}`)}
                    <Field
                      id={`password-${user.id}`}
                      name="password"
                      type="password"
                      label={t('users.newPassword')}
                      hint={t('users.firstPasswordHint', { min: PASSWORD_MIN_LENGTH })}
                      autoComplete="new-password"
                      minLength={PASSWORD_MIN_LENGTH}
                      maxLength={PASSWORD_MAX_LENGTH}
                      required
                      error={error(`reset-${user.id}`, 'password', 'password')}
                    />
                    <SubmitButton className={outlineButton} sending={t('sending')}>
                      {t('users.reset')}
                    </SubmitButton>
                  </form>
                </details>
              )}
            </li>
          ))}
        </ul>
      </PageMain>
    </>
  );
}

function UserSummary({
  user,
  isYou,
  labels,
}: {
  user: AdminUserRow;
  isYou: boolean;
  labels: { you: string; role: string; status: string; lastLogin: string };
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <p className="font-semibold">
        {user.name}
        {isYou && <span className="ms-2 rounded-md bg-surface-container-low px-2 text-sm font-normal">{labels.you}</span>}
      </p>
      <p className="break-all text-on-surface-variant">{user.email}</p>
      <p>
        {labels.role} · {labels.status}
      </p>
      <p className="text-sm text-on-surface-variant">{labels.lastLogin}</p>
    </div>
  );
}

function RoleSelect({
  id,
  label,
  owner,
  staff,
  value,
}: {
  id: string;
  label: string;
  owner: string;
  staff: string;
  value: 'owner' | 'staff';
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      <select id={id} name="role" defaultValue={value} className={inputField}>
        <option value="staff">{staff}</option>
        <option value="owner">{owner}</option>
      </select>
    </div>
  );
}
