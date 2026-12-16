import { LOCALE_STORAGE_KEY, localeCookieHeader } from '@/lib/locale-choice';

/**
 * Closes an open menu (`<details data-dismiss>`, e.g. the language menu) on
 * Escape or on a tap or click outside it, as a native popover would.
 *
 * A plain inline script in the root layout, not a React component: it needs no
 * extra download, works before the page's JavaScript arrives, and its
 * listeners on `document` also cover pages shown later by client navigation.
 * The empty touchstart listener makes iOS Safari show :active (pressed) styles.
 * A tap on a language in the language menu (`data-choose-locale`) also
 * remembers it, as the gate does (src/lib/locale-choice.ts).
 */
export const dismissMenusScript = `(() => {
  const openMenus = () => document.querySelectorAll('details[data-dismiss][open]');
  document.addEventListener('pointerdown', (event) => {
    for (const menu of openMenus()) if (!menu.contains(event.target)) menu.open = false;
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    for (const menu of openMenus()) {
      const hadFocus = menu.contains(document.activeElement);
      menu.open = false;
      if (hadFocus) menu.querySelector('summary').focus();
    }
  });
  document.addEventListener('touchstart', () => {}, { passive: true });
  document.addEventListener('click', (event) => {
    const locale = event.target.closest?.('[data-choose-locale]')?.dataset.chooseLocale;
    if (!locale) return;
    document.cookie = ${JSON.stringify(localeCookieHeader('en'))}.replace('=en;', '=' + locale + ';');
    try { localStorage.setItem(${JSON.stringify(LOCALE_STORAGE_KEY)}, locale); } catch {}
  });
})();`;
