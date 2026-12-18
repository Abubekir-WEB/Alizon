import { getLocale, getTranslations } from 'next-intl/server';
import { logoutAction } from '@/actions/admin/auth';
import { LanguageMenu } from '@/components/shop/language-menu';
import { ChevronDownIcon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import type { Admin } from '@/server/admin/auth';
import { can, type Permission } from '@/server/admin/permissions';
import { chapaTestModeActive } from '@/server/payments/config';
import { SubmitButton } from './submit-button';

/** The admin pages, in menu order, each with the permission it needs. */
const PAGES = [
  { href: '/admin', label: 'dashboard', permission: 'orders.view' },
  { href: '/admin/orders', label: 'orders', permission: 'orders.view' },
  { href: '/admin/deliveries', label: 'deliveries', permission: 'orders.view' },
  { href: '/admin/payments', label: 'payments', permission: 'orders.view' },
  { href: '/admin/products', label: 'products', permission: 'stock.adjust' },
  { href: '/admin/categories', label: 'categories', permission: 'catalog.manage' },
  { href: '/admin/banners', label: 'banners', permission: 'banners.edit' },
  { href: '/admin/zones', label: 'zones', permission: 'delivery.manage' },
  { href: '/admin/slots', label: 'slots', permission: 'delivery.manage' },
  { href: '/admin/slot-templates', label: 'slotTemplates', permission: 'delivery.manage' },
  { href: '/admin/payment-settings', label: 'paymentSettings', permission: 'payments.settings' },
  { href: '/admin/messages', label: 'messageSettings', permission: 'messages.settings' },
  { href: '/admin/users', label: 'users', permission: 'users.manage' },
  { href: '/admin/searches', label: 'searches', permission: 'catalog.manage' },
  { href: '/admin/audit', label: 'audit', permission: 'audit.view' },
  { href: '/admin/account', label: 'account', permission: 'account.self' },
] as const satisfies readonly { href: string; label: string; permission: Permission }[];

const menuItem =
  'flex min-h-12 w-full items-center px-4 text-left text-on-surface hover:bg-surface-container-low active:bg-surface-container-low aria-[current=page]:font-semibold aria-[current=page]:text-primary';

/**
 * The header on every signed-in admin page: the menu (only the pages this
 * admin's role can open; the server checks again on every page and action),
 * the language menu and the admin's name. `path` is this page's address
 * without the language, for the language menu.
 */
export async function AdminHeader({ admin, path }: { admin: Admin; path: string }) {
  const t = await getTranslations('Admin');
  const header = await getTranslations('Header');
  const locale = await getLocale();
  // An admin who must choose a new password can only do that (authorize()).
  const pages = PAGES.filter(
    (page) => can(admin.role, page.permission) && (!admin.mustChangePassword || page.permission === 'account.self'),
  );

  // Test keys are in use: nothing paid online is real money. Said on every admin page.
  const testMode = chapaTestModeActive();

  return (
    <header className="border-b border-outline-variant bg-surface">
      {testMode && (
        <p role="note" className="border-b-2 border-accent bg-surface-container-low px-4 py-2 text-center text-sm font-semibold text-on-surface">
          {t('testMode')}
        </p>
      )}
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-30 focus:rounded-md focus:bg-surface focus:px-4 focus:py-3 focus:font-semibold focus:text-primary"
      >
        {header('skipToContent')}
      </a>
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-2 px-4">
        <details data-dismiss className="group relative">
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-1.5 rounded-md pr-2 font-semibold text-primary hover:bg-surface-container-low active:bg-surface-container-low [&::-webkit-details-marker]:hidden">
            <span translate="no" className="text-xl">
              Alizon
            </span>
            <span>{t('nav.menu')}</span>
            <ChevronDownIcon className="size-4 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <nav
            aria-label={t('nav.label')}
            className="absolute left-0 z-20 mt-1 min-w-60 rounded-md border border-outline-variant bg-surface py-1 shadow-md"
          >
            <ul>
              {pages.map((page) => (
                <li key={page.href}>
                  <Link href={page.href} aria-current={page.href === path ? 'page' : undefined} className={menuItem}>
                    {t(`nav.${page.label}`)}
                  </Link>
                </li>
              ))}
              <li>
                <Link href="/" className={menuItem}>
                  {t('nav.shop')}
                </Link>
              </li>
              <li className="border-t border-outline-variant">
                <form action={logoutAction}>
                  <input type="hidden" name="locale" value={locale} />
                  <SubmitButton className={menuItem} sending={t('sending')}>
                    {t('nav.signOut')}
                  </SubmitButton>
                </form>
              </li>
            </ul>
          </nav>
        </details>
        <LanguageMenu href={path} />
        <p className="w-full pb-2 text-sm text-on-surface-variant">
          {t('signedInAs', { name: admin.name, role: t(`roles.${admin.role}`) })}
        </p>
      </div>
    </header>
  );
}
