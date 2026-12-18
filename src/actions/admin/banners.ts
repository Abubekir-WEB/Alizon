'use server';

import {
  approveBanner,
  archiveBanner,
  type BannerActionResult,
  copyBannerToNextYear,
  removeBannerPhoto,
  saveBanner,
  sendBackBanner,
  setBannerOverride,
} from '@/server/admin/banners';
import { refreshBanners } from '@/server/banners-cache';
import { formLocale, formText } from '../request';
import { adminRedirect, attemptAdminWork, fieldErrorQuery } from './session';

// The seasonal banner forms: thin wrappers around src/server/admin/banners.ts,
// which checks the role, locks the banner and audits each change. After a
// change the shop's cached banners are refreshed at once. Answers are the page
// again with codes in its address (post/redirect/get); a refused save keeps
// what was typed (admin pages only, like the product form).

const LANGUAGES = ['En', 'Am', 'Om'] as const;
const TEXT_FIELDS = [
  'occasion',
  'placement',
  'theme',
  'priority',
  'startsAt',
  'endsAt',
  'linkKind',
  'linkCategoryId',
  'linkProductId',
  'linkQuery',
  'deliverBy',
  ...LANGUAGES.flatMap((l) => [`title${l}`, `subtitle${l}`, `button${l}`, `alt${l}`]),
];
const CHECKBOXES = ['reviewedAm', 'reviewedOm'];

function bannerInput(formData: FormData) {
  const linkKind = formText(formData, 'linkKind');
  const text = (l: (typeof LANGUAGES)[number]) => ({
    title: formText(formData, `title${l}`),
    subtitle: formText(formData, `subtitle${l}`),
    button: formText(formData, `button${l}`),
    alt: formText(formData, `alt${l}`),
  });
  return {
    id: formText(formData, 'id'),
    occasion: formText(formData, 'occasion'),
    placement: formText(formData, 'placement'),
    theme: formText(formData, 'theme'),
    priority: formText(formData, 'priority'),
    startsAt: formText(formData, 'startsAt'),
    endsAt: formText(formData, 'endsAt'),
    linkKind,
    linkId: formText(formData, linkKind === 'product' ? 'linkProductId' : 'linkCategoryId'),
    linkQuery: formText(formData, 'linkQuery'),
    deliverBy: formText(formData, 'deliverBy'),
    text: { en: text('En'), am: text('Am'), om: text('Om') },
    reviewed: { am: formText(formData, 'reviewedAm') === 'on', om: formText(formData, 'reviewedOm') === 'on' },
  };
}

function typedValues(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const field of TEXT_FIELDS) values[`v_${field}`] = formText(formData, field).slice(0, 300);
  for (const box of CHECKBOXES) values[`v_${box}`] = formText(formData, box) === 'on' ? 'on' : 'off';
  return values;
}

export async function saveBannerAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const id = formText(formData, 'id');
  const result = await attemptAdminWork(locale, 'saveBannerAction', (context) => saveBanner(bannerInput(formData), context));
  if (result.status === 'saved') {
    refreshBanners('action', result.shopPlace);
    adminRedirect(locale, `/admin/banners/${result.id}`, { done: id ? 'saved' : 'created' });
  }
  if (result.status === 'not_found') adminRedirect(locale, '/admin/banners', { problem: 'not_found' });
  const page = /^\d{1,10}$/.test(id) ? `/admin/banners/${id}` : '/admin/banners/new';
  adminRedirect(locale, page, {
    form: 'banner',
    ...(result.status === 'invalid' ? fieldErrorQuery(result.fieldErrors) : { problem: result.status }),
    ...typedValues(formData),
  });
}

/** Approve, send back, force on or off, archive, copy to next year, or remove the picture (field `do`). */
export async function bannerAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const id = formText(formData, 'id');
  const action = formText(formData, 'do');
  const page = `/admin/banners/${/^\d{1,10}$/.test(id) ? id : ''}`;
  const result = await attemptAdminWork(locale, 'bannerAction', async (context): Promise<BannerActionResult | { status: 'done'; id: number } | { status: 'no_date' }> => {
    switch (action) {
      case 'approve':
        return approveBanner({ id }, context);
      case 'send_back':
        return sendBackBanner({ id, note: formText(formData, 'note') }, context);
      case 'override':
        return setBannerOverride({ id, override: formText(formData, 'override') }, context);
      case 'archive':
        return archiveBanner({ id }, context);
      case 'copy':
        return copyBannerToNextYear({ id }, context);
      case 'remove_photo':
        return removeBannerPhoto({ bannerId: id }, context);
      default:
        return { status: 'not_allowed' };
    }
  });
  if (result.status === 'done') {
    // A copy is a new draft: the shop doesn't change.
    if ('id' in result) adminRedirect(locale, `/admin/banners/${result.id}`, { done: 'copied' });
    refreshBanners('action', result.shopPlace);
    adminRedirect(locale, page, { done: action });
  }
  if (result.status === 'not_found') adminRedirect(locale, '/admin/banners', { problem: 'not_found' });
  adminRedirect(locale, page, { form: 'actions', problem: result.status });
}
