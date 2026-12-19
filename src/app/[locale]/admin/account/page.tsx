import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { changePasswordAction } from '@/actions/admin/auth';
import { requireAdmin } from '@/actions/admin/session';
import { AdminHeader } from '@/components/admin/admin-header';
import { Field } from '@/components/admin/field';
import { Notice } from '@/components/admin/notice';
import { fieldProblem, problemValues, queryCode } from '@/components/admin/query';
import { SubmitButton } from '@/components/admin/submit-button';
import { PageMain } from '@/components/shop/page-main';
import { primaryButton } from '@/components/ui/styles';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@/db/admin-accounts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Admin');
  return { title: t('account.title') };
}

/** Every admin's own account: their role and a new password (required after a reset). */
export default async function AdminAccountPage({ searchParams }: PageProps<'/[locale]/admin/account'>) {
  const admin = await requireAdmin('account.self');
  const locale = await getLocale();
  const t = await getTranslations('Admin');
  const params = await searchParams;
  const changed = queryCode(params, 'done', ['changed']);
  const failed = queryCode(params, 'problem', ['failed']);
  const current = fieldProblem(params, 'current');
  const password = fieldProblem(params, 'password');

  return (
    <>
      <AdminHeader admin={admin} path="/admin/account" />
      <PageMain className="mx-auto flex max-w-md flex-col gap-4 px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-container">{t('account.title')}</h1>
        <div>
          <p className="font-semibold">{admin.name}</p>
          <p className="break-all">{admin.email}</p>
          <p>{t('account.role', { role: t(`roles.${admin.role}`) })}</p>
        </div>
        {changed && <Notice tone="done">{t('account.changed')}</Notice>}
        {failed && <Notice tone="problem">{t('problems.failed')}</Notice>}
        {admin.mustChangePassword && !changed && <Notice tone="problem">{t('account.mustChange')}</Notice>}
        <form action={changePasswordAction} className="flex flex-col gap-4">
          <input type="hidden" name="locale" value={locale} />
          {/* For password managers: which account this password belongs to. */}
          <input type="hidden" name="username" autoComplete="username" value={admin.email} />
          <Field
            id="account-current"
            name="current"
            type="password"
            label={t('account.current')}
            autoComplete="current-password"
            maxLength={PASSWORD_MAX_LENGTH}
            required
            error={current && t(`problems.${current}`, problemValues('password'))}
          />
          <Field
            id="account-password"
            name="password"
            type="password"
            label={t('account.newPassword')}
            hint={t('account.passwordHint', { min: PASSWORD_MIN_LENGTH })}
            autoComplete="new-password"
            minLength={PASSWORD_MIN_LENGTH}
            maxLength={PASSWORD_MAX_LENGTH}
            required
            error={password && t(`problems.${password}`, problemValues('password'))}
          />
          <SubmitButton className={primaryButton} sending={t('sending')}>
            {t('account.submit')}
          </SubmitButton>
        </form>
      </PageMain>
    </>
  );
}
