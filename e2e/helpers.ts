import { expect, type Page } from '@playwright/test';
import { createTranslator, type Locale } from 'next-intl';
import am from '../messages/am.json';
import en from '../messages/en.json';
import om from '../messages/om.json';

// Shared by the end-to-end specs.

export const messages = { am, om, en };

/** next-intl's translator for one language, to build the exact text a page shows. */
export function translator(locale: Locale) {
  return createTranslator({ locale, messages: messages[locale] as typeof en });
}

export const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'page must not scroll sideways').toBeLessThanOrEqual(0);
}

/** Visible links, buttons and fields smaller than 48x48 px (DESIGN.md §5), as "WxH text". */
export function smallTapTargets(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('a[href], button, summary, input:not([type="hidden"]), select, textarea')]
      .filter((element) => element.checkVisibility())
      .map((element) => {
        // A stretched link (an absolutely placed ::after over its card, as on
        // product cards) is tapped anywhere on the card.
        const after = getComputedStyle(element, '::after');
        const card = after.content !== 'none' && after.position === 'absolute' ? (element as HTMLElement).offsetParent : null;
        // A radio button or checkbox is tapped anywhere on the label around it.
        const label = element.matches('input[type="radio"], input[type="checkbox"]') ? element.closest('label') : null;
        return { element, box: (card ?? label ?? element).getBoundingClientRect() };
      })
      // 1px boxes are visually hidden until focused (the skip link).
      .filter(({ box }) => box.width > 1 && box.height > 1 && (box.width < 48 || box.height < 48))
      .map(({ element, box }) => `${Math.round(box.width)}x${Math.round(box.height)} ${element.textContent?.trim()}`),
  );
}
