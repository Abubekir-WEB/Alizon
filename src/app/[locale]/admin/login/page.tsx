import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { loginAction } from '@/actions/admin/auth';
import { signedInAdmin } from '@/actions/admin/session';
import { Field } from '@/components/admin/field';
import { Notice } from '@/components/admin/notice';
import { queryCode } from '@/components/admin/query';
import { SubmitButton } from '@/components/admin/submit-button';
import { LanguageMenu } from '@/components/shop/language-menu';
import { PageMain } from '@/components/shop/page-main';
import { primaryButton } from '@/components/ui/styles';
import { PASSWORD_MAX_LENGTH } from '@/db/admin-accounts';
import { redirect } from '@/i18n/navigation';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Admin');
  return { title: t('login.title') };
}

const PROBLEMS = ['refused', 'invalid', 'rate_limited', 'failed'] as const;

/** Admin sign-in: email and password. A signed-in admin goes straight on. */
export default async function AdminLoginPage({ searchParams }: PageProps<'/[locale]/admin/login'>) {
  const locale = await getLocale();
  const admin = await signedInAdmin();
  if (admin) redirect({ href: admin.mustChangePassword ? '/admin/account' : '/admin', locale });

  const t = await getTranslations('Admin');
  const params = await searchParams;
  const problem = queryCode(params, 'problem', PROBLEMS);
  const signedOut = queryCode(params, 'done', ['signed_out']);
  const minutes = Math.min(Math.max(Number.parseInt(String(params.minutes), 10) || 15, 1), 1440);

  return (
    <>
      <header className="border-b border-outline-variant bg-surface">
        <div className="mx-auto flex max-w-md items-center justify-between gap-2 px-4">
          <span translate="no" className="inline-flex min-h-12 items-center text-2xl font-semibold text-primary">
            Alizon
          </span>
          <LanguageMenu href="/admin/login" />
        </div>
      </header>
      <PageMain className="mx-auto flex max-w-md flex-col gap-4 px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-container">{t('login.title')}</h1>
        {signedOut && !problem && <Notice tone="done">{t('login.signedOut')}</Notice>}
        {problem && (
          <Notice tone="problem">
            {problem === 'rate_limited' ? t('login.rateLimited', { minutes }) : t(`login.${problem}`)}
          </Notice>
        )}
        <form action={loginAction} className="flex flex-col gap-4">
          <input type="hidden" name="locale" value={locale} />
          <Field
            id="admin-email"
            name="email"
            type="email"
            label={t('login.email')}
            autoComplete="username"
            spellCheck={false}
            autoCapitalize="none"
            maxLength={254}
            required
          />
          <Field
            id="admin-password"
            name="password"
            type="password"
            label={t('login.password')}
            autoComplete="current-password"
            maxLength={PASSWORD_MAX_LENGTH}
            required
          />
          <SubmitButton className={primaryButton} sending={t('sending')}>
            {t('login.submit')}
          </SubmitButton>
        </form>
      </PageMain>
    </>
  );
}
