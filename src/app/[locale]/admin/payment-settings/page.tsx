import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { savePaymentSettingsAction } from '@/actions/admin/payments';
import { adminContext, requireAdmin } from '@/actions/admin/session';
import { AdminHeader } from '@/components/admin/admin-header';
import { Field } from '@/components/admin/field';
import { Notice } from '@/components/admin/notice';
import { queryCode, typedValue } from '@/components/admin/query';
import { SubmitButton } from '@/components/admin/submit-button';
import { PageMain } from '@/components/shop/page-main';
import { inputField, primaryButton } from '@/components/ui/styles';
import { etbInputText } from '@/lib/money';
import { getPaymentSettings, type SettingsField, type SettingsProblem } from '@/server/admin/payments';
import { chapaConfigured, chapaMode } from '@/server/payments/config';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Admin');
  return { title: t('paySettings.title') };
}

const PROBLEMS: readonly SettingsProblem[] = ['required', 'too_long', 'too_short', 'invalid', 'partial_bank'];

/** The owner's payment settings: bank account, cash on delivery rules and payment windows. */
export default async function PaymentSettingsPage({ searchParams }: PageProps<'/[locale]/admin/payment-settings'>) {
  const admin = await requireAdmin('payments.settings');
  const locale = await getLocale();
  const t = await getTranslations('Admin');
  const query = await searchParams;
  const settings = await getPaymentSettings({}, await adminContext());
  const done = queryCode(query, 'done', ['saved']);
  const problem = queryCode(query, 'problem', ['failed']);
  const refused = Object.keys(query).some((key) => key.startsWith('error_'));
  const saved: Record<string, string> = {
    bankName: settings.bankName,
    bankAccountName: settings.bankAccountName,
    bankAccountNumber: settings.bankAccountNumber,
    bankNote: settings.bankNote,
    codMax: etbInputText(settings.codMaxSantim),
    chapaWindow: String(settings.chapaWindowMinutes),
    bankWindow: String(settings.bankWindowMinutes),
    codConfirmWindow: String(settings.codConfirmWindowMinutes),
  };
  const value = (field: string) => (refused ? (typedValue(query, field) ?? saved[field]) : saved[field]);
  const checked = (field: 'codEnabled' | 'codNewCustomerConfirmation', fallback: boolean) => {
    const typed = refused ? typedValue(query, field) : undefined;
    return typed === undefined ? (refused ? false : fallback) : typed === 'on';
  };
  const error = (field: SettingsField, max: number) => {
    const code = queryCode(query, `error_${field}`, PROBLEMS);
    if (!code) return undefined;
    return t(`paySettings.problem.${code}`, { max });
  };
  const chapaState = chapaConfigured()
    ? t(`paySettings.chapa.${chapaMode()}`)
    : t('paySettings.chapa.off');

  return (
    <>
      <AdminHeader admin={admin} path="/admin/payment-settings" />
      <PageMain className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-container">{t('paySettings.title')}</h1>
        <p className="text-on-surface-variant">{t('paySettings.intro')}</p>
        <p className="font-semibold">{chapaState}</p>
        {done && <Notice tone="done">{t('paySettings.done')}</Notice>}
        {problem && <Notice tone="problem">{t('problems.failed')}</Notice>}
        {refused && <Notice tone="problem">{t('paySettings.fixFields')}</Notice>}

        <form action={savePaymentSettingsAction} className="flex flex-col gap-6">
          <input type="hidden" name="locale" value={locale} />

          <fieldset className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-4">
            <legend className="px-1 text-lg font-semibold">{t('paySettings.bank')}</legend>
            <p className="text-sm text-on-surface-variant">{t('paySettings.bankHint')}</p>
            <Field id="bank-name" name="bankName" label={t('paySettings.bankName')} defaultValue={value('bankName')} maxLength={80} autoComplete="off" error={error('bankName', 80)} />
            <Field id="bank-account-name" name="bankAccountName" label={t('paySettings.bankAccountName')} defaultValue={value('bankAccountName')} maxLength={80} autoComplete="off" error={error('bankAccountName', 80)} />
            <Field id="bank-account-number" name="bankAccountNumber" label={t('paySettings.bankAccountNumber')} defaultValue={value('bankAccountNumber')} inputMode="numeric" maxLength={40} autoComplete="off" error={error('bankAccountNumber', 40)} />
            <div className="flex flex-col gap-1">
              <label htmlFor="bank-note" className="font-semibold">
                {t('paySettings.bankNote')}
              </label>
              {error('bankNote', 300) && <p className="font-semibold text-error">{error('bankNote', 300)}</p>}
              <textarea id="bank-note" name="bankNote" rows={2} maxLength={300} defaultValue={value('bankNote')} className={inputField} />
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-4">
            <legend className="px-1 text-lg font-semibold">{t('paySettings.cod')}</legend>
            <label className="flex min-h-12 items-center gap-3">
              <input type="checkbox" name="codEnabled" defaultChecked={checked('codEnabled', settings.codEnabled)} className="size-6 shrink-0 accent-primary" />
              {t('paySettings.codEnabled')}
            </label>
            <Field id="cod-max" name="codMax" label={t('paySettings.codMax')} hint={t('paySettings.codMaxHint')} defaultValue={value('codMax')} inputMode="decimal" maxLength={20} autoComplete="off" required error={error('codMax', 20)} />
            <label className="flex min-h-12 items-center gap-3">
              <input type="checkbox" name="codNewCustomerConfirmation" defaultChecked={checked('codNewCustomerConfirmation', settings.codNewCustomerConfirmation)} className="size-6 shrink-0 accent-primary" />
              {t('paySettings.codNewCustomer')}
            </label>
          </fieldset>

          <fieldset className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-4">
            <legend className="px-1 text-lg font-semibold">{t('paySettings.windows')}</legend>
            <p className="text-sm text-on-surface-variant">{t('paySettings.windowsHint')}</p>
            <Field id="window-chapa" name="chapaWindow" label={t('paySettings.chapaWindow')} defaultValue={value('chapaWindow')} inputMode="numeric" maxLength={5} autoComplete="off" required error={error('chapaWindow', 10080)} />
            <Field id="window-bank" name="bankWindow" label={t('paySettings.bankWindow')} defaultValue={value('bankWindow')} inputMode="numeric" maxLength={5} autoComplete="off" required error={error('bankWindow', 10080)} />
            <Field id="window-cod" name="codConfirmWindow" label={t('paySettings.codConfirmWindow')} defaultValue={value('codConfirmWindow')} inputMode="numeric" maxLength={5} autoComplete="off" required error={error('codConfirmWindow', 10080)} />
          </fieldset>

          <SubmitButton className={primaryButton} sending={t('sending')}>
            {t('paySettings.save')}
          </SubmitButton>
        </form>
      </PageMain>
    </>
  );
}
