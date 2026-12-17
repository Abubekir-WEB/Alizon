import 'server-only';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { bannerTranslations, banners, categories, products } from '@/db/schema';
import {
  addisDateTimeToUtc,
  BANNER_OCCASIONS,
  BANNER_OVERRIDES,
  BANNER_PLACEMENTS,
  BANNER_SOURCE_LOCALE,
  BANNER_THEMES,
} from '@/lib/banners';
import { collectionQuery } from '@/lib/product-filters';
import { type Tx, writeAudit } from '../audit';
import { type AdminContext, adminActor, authorize } from './auth';

// Seasonal banners for the admin (docs/seasonal-banners-plan.md). Staff
// (banners.edit) create and edit drafts; the owner (banners.approve) approves
// them, sends them back with a note, or forces one on or off. Any edit of an
// approved banner makes it a draft again, so the shop never shows text the
// owner hasn't seen. Every change writes an audit entry in its transaction.
// Callers refresh the shop's cached banners afterwards.

const LOCALES = ['en', 'am', 'om'] as const;
type BannerLocale = (typeof LOCALES)[number];
const LINK_KINDS = ['none', 'category', 'product', 'collection'] as const;

export const TITLE_MAX = 60;
export const SUBTITLE_MAX = 120;
export const BUTTON_MAX = 24;
export const ALT_MAX = 120;
export const NOTE_MAX = 300;

const id = z.coerce.number().int().positive().max(2_147_483_647);
const text = z.string().max(2000).default('');

const textSchema = z.object({ title: text, subtitle: text, button: text, alt: text });

const bannerInputSchema = z.object({
  id: z.string().max(12).default(''),
  occasion: text,
  placement: text,
  theme: text,
  priority: text,
  startsAt: text,
  endsAt: text,
  linkKind: text,
  linkId: text,
  linkQuery: text,
  deliverBy: text,
  text: z.object({ en: textSchema, am: textSchema, om: textSchema }),
  /** A native speaker approved the am / om text. */
  reviewed: z.object({ am: z.boolean().default(false), om: z.boolean().default(false) }).default({ am: false, om: false }),
});
export type BannerInput = z.input<typeof bannerInputSchema>;

export type BannerProblem = 'required' | 'invalid' | 'too_long' | 'ends_before_start' | 'link_missing' | 'button_required';
/** Keys: occasion, placement, theme, priority, startsAt, endsAt, link, deliverBy, and title/subtitle/button/alt + En/Am/Om. */
export type BannerFieldErrors = Partial<Record<string, BannerProblem>>;

export type SaveBannerResult =
  | { status: 'saved'; id: number }
  | { status: 'invalid'; fieldErrors: BannerFieldErrors }
  | { status: 'not_found' }
  /** An archived banner can't be edited (copy it instead). */
  | { status: 'not_allowed' };

type Texts = Partial<Record<BannerLocale, { title: string; subtitle: string | null; buttonText: string | null; imageAlt: string | null }>>;

const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;
const suffix = (locale: BannerLocale) => locale[0].toUpperCase() + locale.slice(1);
const oneOf = <T extends string>(list: readonly T[], value: string): T | null =>
  (list as readonly string[]).includes(value) ? (value as T) : null;

/** What staff typed → the values to store, or the problems per field. */
function readBanner(data: z.output<typeof bannerInputSchema>) {
  const errors: BannerFieldErrors = {};
  const occasion = oneOf(BANNER_OCCASIONS, data.occasion);
  if (!occasion) errors.occasion = 'required';
  const placement = oneOf(BANNER_PLACEMENTS, data.placement);
  if (!placement) errors.placement = 'required';
  const theme = oneOf(BANNER_THEMES, data.theme);
  if (!theme) errors.theme = 'required';
  const priorityText = data.priority.trim() || '0';
  const priority = /^\d{1,3}$/.test(priorityText) ? Number(priorityText) : NaN;
  if (!(priority >= 0 && priority <= 100)) errors.priority = 'invalid';

  const startsAt = data.startsAt.trim() ? addisDateTimeToUtc(data.startsAt) : null;
  const endsAt = data.endsAt.trim() ? addisDateTimeToUtc(data.endsAt) : null;
  if (!startsAt) errors.startsAt = data.startsAt.trim() ? 'invalid' : 'required';
  if (!endsAt) errors.endsAt = data.endsAt.trim() ? 'invalid' : 'required';
  if (startsAt && endsAt && endsAt <= startsAt) errors.endsAt = 'ends_before_start';

  const deliverBy = data.deliverBy.trim() || null;
  if (deliverBy && (!LOCAL_DATE.test(deliverBy) || Number.isNaN(Date.parse(`${deliverBy}T00:00:00Z`)))) errors.deliverBy = 'invalid';

  const linkKind = oneOf(LINK_KINDS, data.linkKind || 'none');
  let link: { categoryId: number | null; productId: number | null; query: string | null } = { categoryId: null, productId: null, query: null };
  if (!linkKind) errors.link = 'invalid';
  else if (linkKind === 'category' || linkKind === 'product') {
    const linkId = id.safeParse(data.linkId.trim());
    if (!linkId.success) errors.link = 'required';
    else link = linkKind === 'category' ? { ...link, categoryId: linkId.data } : { ...link, productId: linkId.data };
  } else if (linkKind === 'collection') {
    const query = collectionQuery(data.linkQuery);
    if (query === null) errors.link = 'invalid';
    else link = { ...link, query };
  }
  const hasLink = linkKind !== null && linkKind !== 'none';

  const texts: Texts = {};
  for (const locale of LOCALES) {
    const typed = data.text[locale];
    const title = typed.title.trim();
    const subtitle = typed.subtitle.trim() || null;
    const buttonText = typed.button.trim() || null;
    const imageAlt = typed.alt.trim() || null;
    const key = suffix(locale);
    // Only the source language is required; an empty am / om shows English.
    if (!title) {
      if (locale === BANNER_SOURCE_LOCALE) errors[`title${key}`] = 'required';
      continue;
    }
    if (title.length > TITLE_MAX) errors[`title${key}`] = 'too_long';
    if (subtitle && subtitle.length > SUBTITLE_MAX) errors[`subtitle${key}`] = 'too_long';
    if (buttonText && buttonText.length > BUTTON_MAX) errors[`button${key}`] = 'too_long';
    if (hasLink && !buttonText) errors[`button${key}`] = 'button_required';
    if (imageAlt && imageAlt.length > ALT_MAX) errors[`alt${key}`] = 'too_long';
    texts[locale] = { title, subtitle, buttonText, imageAlt };
  }

  if (Object.keys(errors).length > 0 || !occasion || !placement || !theme || !startsAt || !endsAt) {
    return { ok: false as const, errors };
  }
  return {
    ok: true as const,
    row: {
      occasion,
      placement,
      theme,
      priority,
      startsAt,
      endsAt,
      deliverBy,
      linkCategoryId: link.categoryId,
      linkProductId: link.productId,
      linkQuery: link.query,
    },
    texts,
  };
}

/** A category or product the link may point at (not deleted). Share-locked until the save ends. */
async function linkExists(tx: Tx, row: { linkCategoryId: number | null; linkProductId: number | null }): Promise<boolean> {
  if (row.linkCategoryId !== null) {
    const [found] = await tx
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.id, row.linkCategoryId), isNull(categories.deletedAt)))
      .for('share');
    return found !== undefined;
  }
  if (row.linkProductId !== null) {
    const [found] = await tx
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.id, row.linkProductId), isNull(products.deletedAt)))
      .for('share');
    return found !== undefined;
  }
  return true;
}

async function readTexts(tx: Tx, bannerId: number): Promise<Texts> {
  const rows = await tx.select().from(bannerTranslations).where(eq(bannerTranslations.bannerId, bannerId));
  return Object.fromEntries(
    rows.map((row) => [row.locale, { title: row.title, subtitle: row.subtitle, buttonText: row.buttonText, imageAlt: row.imageAlt }]),
  );
}

async function writeTexts(tx: Tx, bannerId: number, texts: Texts, reviewed: { am: boolean; om: boolean }): Promise<void> {
  for (const locale of LOCALES) {
    const value = texts[locale];
    if (!value) {
      await tx.delete(bannerTranslations).where(and(eq(bannerTranslations.bannerId, bannerId), eq(bannerTranslations.locale, locale)));
      continue;
    }
    const needsReview = locale === BANNER_SOURCE_LOCALE ? false : !reviewed[locale];
    await tx
      .insert(bannerTranslations)
      .values({ bannerId, locale, ...value, needsReview })
      .onConflictDoUpdate({
        target: [bannerTranslations.bannerId, bannerTranslations.locale],
        set: { ...value, needsReview, updatedAt: new Date() },
      });
  }
}

type BannerRow = typeof banners.$inferSelect;

/** What the audit log keeps of a banner (no admin names: their ids are enough). */
function auditView(row: Omit<BannerRow, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>, texts?: Texts) {
  return {
    occasion: row.occasion,
    status: row.status,
    placement: row.placement,
    priority: row.priority,
    theme: row.theme,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    override: row.override,
    linkCategoryId: row.linkCategoryId,
    linkProductId: row.linkProductId,
    linkQuery: row.linkQuery,
    imageKey: row.imageKey,
    deliverBy: row.deliverBy,
    approvedBy: row.approvedBy,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    reviewNote: row.reviewNote,
    ...(texts ? { texts } : {}),
  };
}

/**
 * Creates a banner (no id) as a draft, or changes one. Changing an approved
 * banner makes it a draft again until the owner approves the new version.
 */
export async function saveBanner(input: unknown, context: AdminContext): Promise<SaveBannerResult> {
  const admin = await authorize(context, 'banners.edit');
  const parsed = bannerInputSchema.safeParse(input);
  if (!parsed.success) return { status: 'invalid', fieldErrors: { titleEn: 'required' } };
  const bannerId = parsed.data.id ? id.safeParse(parsed.data.id) : null;
  if (bannerId && !bannerId.success) return { status: 'not_found' };
  const read = readBanner(parsed.data);
  if (!read.ok) return { status: 'invalid', fieldErrors: read.errors };
  const { row, texts } = read;

  return getDb().transaction(async (tx): Promise<SaveBannerResult> => {
    if (!(await linkExists(tx, row))) return { status: 'invalid', fieldErrors: { link: 'link_missing' } };
    if (!bannerId) {
      const [created] = await tx
        .insert(banners)
        .values({ ...row, status: 'draft', createdBy: admin.id, updatedBy: admin.id })
        .returning();
      await writeTexts(tx, created.id, texts, parsed.data.reviewed);
      await writeAudit(tx, [
        { ...adminActor(admin), action: 'banner.created', entityType: 'banner', entityId: String(created.id), before: null, after: auditView(created, texts) },
      ]);
      return { status: 'saved', id: created.id };
    }

    const [before] = await tx.select().from(banners).where(eq(banners.id, bannerId.data)).for('update');
    if (!before) return { status: 'not_found' };
    if (before.status === 'archived') return { status: 'not_allowed' };
    const textsBefore = await readTexts(tx, before.id);
    const change = { ...row, status: 'draft' as const, approvedBy: null, approvedAt: null, updatedBy: admin.id };
    await tx.update(banners).set(change).where(eq(banners.id, before.id));
    await writeTexts(tx, before.id, texts, parsed.data.reviewed);
    await writeAudit(tx, [
      {
        ...adminActor(admin),
        action: 'banner.updated',
        entityType: 'banner',
        entityId: String(before.id),
        before: auditView(before, textsBefore),
        after: auditView({ ...before, ...change }, texts),
      },
    ]);
    return { status: 'saved', id: before.id };
  });
}

export type BannerActionResult =
  | { status: 'done' }
  | { status: 'not_found' }
  /** The action doesn't fit the banner's state (e.g. approving an archived one). */
  | { status: 'not_allowed' }
  /** Approving a banner whose end time has passed. */
  | { status: 'ended' };

/** Locks the banner, runs the change and audits it; refuses archived banners. */
async function changeBanner(
  bannerId: unknown,
  admin: { id: number },
  action: string,
  change: (before: BannerRow, now: Date) => Partial<BannerRow> | { refuse: 'not_allowed' | 'ended' },
  now: Date,
): Promise<BannerActionResult> {
  const parsed = id.safeParse(bannerId);
  if (!parsed.success) return { status: 'not_found' };
  return getDb().transaction(async (tx): Promise<BannerActionResult> => {
    const [before] = await tx.select().from(banners).where(eq(banners.id, parsed.data)).for('update');
    if (!before) return { status: 'not_found' };
    if (before.status === 'archived') return { status: 'not_allowed' };
    const result = change(before, now);
    if ('refuse' in result) return { status: result.refuse };
    const values = { ...result, updatedBy: admin.id };
    await tx.update(banners).set(values).where(eq(banners.id, before.id));
    await writeAudit(tx, [
      {
        ...adminActor(admin),
        action,
        entityType: 'banner',
        entityId: String(before.id),
        before: auditView(before),
        after: auditView({ ...before, ...values }),
      },
    ]);
    return { status: 'done' };
  });
}

/** The owner approves a draft: it shows in its place between its start and end. The owner may approve their own. */
export async function approveBanner(input: { id: unknown }, context: AdminContext): Promise<BannerActionResult> {
  const admin = await authorize(context, 'banners.approve');
  return changeBanner(input.id, admin, 'banner.approved', (before, now) => {
    if (before.status !== 'draft') return { refuse: 'not_allowed' };
    if (before.override !== 'force_on' && before.endsAt <= now) return { refuse: 'ended' };
    return { status: 'scheduled', approvedBy: admin.id, approvedAt: now, reviewNote: null };
  }, context.now ?? new Date());
}

/** The owner sends a banner back to staff with a note; an approved one stops showing. */
export async function sendBackBanner(input: { id: unknown; note: unknown }, context: AdminContext): Promise<BannerActionResult> {
  const admin = await authorize(context, 'banners.approve');
  const note = typeof input.note === 'string' ? input.note.trim().slice(0, NOTE_MAX) || null : null;
  return changeBanner(input.id, admin, 'banner.sent_back', () => ({ status: 'draft', approvedBy: null, approvedAt: null, reviewNote: note }), context.now ?? new Date());
}

/** The owner shows a banner whatever its dates (force_on), hides it (force_off), or lets the dates decide (none). */
export async function setBannerOverride(input: { id: unknown; override: unknown }, context: AdminContext): Promise<BannerActionResult> {
  const admin = await authorize(context, 'banners.approve');
  const override = typeof input.override === 'string' ? oneOf(BANNER_OVERRIDES, input.override) : null;
  if (!override) return { status: 'not_allowed' };
  return changeBanner(input.id, admin, 'banner.override', () => ({ override }), context.now ?? new Date());
}

/** Puts a banner away: never shown again, kept for the audit log and for copying. */
export async function archiveBanner(input: { id: unknown }, context: AdminContext): Promise<BannerActionResult> {
  const admin = await authorize(context, 'banners.edit');
  return changeBanner(input.id, admin, 'banner.archived', () => ({ status: 'archived' }), context.now ?? new Date());
}
