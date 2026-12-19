import 'server-only';
import { randomBytes } from 'node:crypto';
import { and, asc, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Locale } from 'next-intl';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { adminUsers, bannerTranslations, banners, categories, products, productTranslations } from '@/db/schema';
import { localDate, localMinuteOfDay, localTimeToUtc } from '@/lib/addis-time';
import {
  addisDateTimeToUtc,
  BANNER_OCCASIONS,
  BANNER_OVERRIDES,
  BANNER_PLACEMENTS,
  BANNER_SOURCE_LOCALE,
  BANNER_THEMES,
  type BannerDisplayStatus,
  type BannerPlacement,
  displayStatus,
  NEXT_YEAR_RULE,
  outranks,
  overlaps,
  sameDayNextYear,
} from '@/lib/banners';
import { processBannerPhoto } from '../images/process';
import { bannerHref } from '../banners';
import { type ImageStorage, imageStorage } from '../images/storage';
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

/** Codes the admin pages know (src/components/admin/query.ts FIELD_PROBLEMS). */
export type BannerProblem =
  | 'required'
  | 'too_long'
  | 'number_invalid'
  | 'date_invalid'
  | 'end_not_after_start'
  | 'link_invalid'
  | 'link_missing'
  | 'button_required';
/** Keys: occasion, placement, theme, priority, startsAt, endsAt, link, deliverBy, and title/subtitle/button/alt + En/Am/Om. */
export type BannerFieldErrors = Partial<Record<string, BannerProblem>>;

/**
 * `shopPlace`: the place whose shop pages change (the banner was approved, or
 * now is), so the caller refreshes only those; null for a draft, which the
 * shop never shows.
 */
export type SaveBannerResult =
  | { status: 'saved'; id: number; shopPlace: BannerPlacement | null }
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
  if (!(priority >= 0 && priority <= 100)) errors.priority = 'number_invalid';

  const startsAt = data.startsAt.trim() ? addisDateTimeToUtc(data.startsAt) : null;
  const endsAt = data.endsAt.trim() ? addisDateTimeToUtc(data.endsAt) : null;
  if (!startsAt) errors.startsAt = data.startsAt.trim() ? 'date_invalid' : 'required';
  if (!endsAt) errors.endsAt = data.endsAt.trim() ? 'date_invalid' : 'required';
  if (startsAt && endsAt && endsAt <= startsAt) errors.endsAt = 'end_not_after_start';

  const deliverBy = data.deliverBy.trim() || null;
  if (deliverBy && (!LOCAL_DATE.test(deliverBy) || Number.isNaN(Date.parse(`${deliverBy}T00:00:00Z`)))) errors.deliverBy = 'date_invalid';

  const linkKind = oneOf(LINK_KINDS, data.linkKind || 'none');
  let link: { categoryId: number | null; productId: number | null; query: string | null } = { categoryId: null, productId: null, query: null };
  if (!linkKind) errors.link = 'link_invalid';
  else if (linkKind === 'category' || linkKind === 'product') {
    const linkId = id.safeParse(data.linkId.trim());
    if (!linkId.success) errors.link = 'required';
    else link = linkKind === 'category' ? { ...link, categoryId: linkId.data } : { ...link, productId: linkId.data };
  } else if (linkKind === 'collection') {
    const query = collectionQuery(data.linkQuery);
    if (query === null) errors.link = 'link_invalid';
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
      return { status: 'saved', id: created.id, shopPlace: null };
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
    return { status: 'saved', id: before.id, shopPlace: before.status === 'scheduled' ? before.placement : null };
  });
}

export type BannerActionResult =
  /** shopPlace: as for SaveBannerResult. */
  | { status: 'done'; shopPlace: BannerPlacement | null }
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
    const shown = before.status === 'scheduled' || values.status === 'scheduled';
    return { status: 'done', shopPlace: shown ? before.placement : null };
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

export type BannerTexts = Partial<
  Record<BannerLocale, { title: string; subtitle: string | null; buttonText: string | null; imageAlt: string | null; needsReview: boolean }>
>;

export type AdminBannerRow = {
  id: number;
  occasion: BannerRow['occasion'];
  status: BannerDisplayStatus;
  placement: BannerRow['placement'];
  priority: number;
  override: BannerRow['override'];
  startsAt: Date;
  endsAt: Date;
  /** In the admin's language, or English. */
  title: string;
  /** am or om text missing, or not yet approved by a native speaker. */
  needsReview: boolean;
  /** Approved banners of the same place that hide this one for part of its time (higher rank). */
  hiddenBy: { id: number; title: string; from: Date; to: Date }[];
};

async function titlesOf(ids: number[], locale: Locale): Promise<Map<number, { title: string; needsReview: boolean }>> {
  const titles = new Map<number, { title: string; needsReview: boolean }>();
  if (ids.length === 0) return titles;
  const rows = await getDb().select().from(bannerTranslations).where(inArray(bannerTranslations.bannerId, ids));
  for (const id of ids) {
    const own = rows.filter((row) => row.bannerId === id);
    const title = (own.find((row) => row.locale === locale) ?? own.find((row) => row.locale === BANNER_SOURCE_LOCALE))?.title ?? '';
    const needsReview = (['am', 'om'] as const).some((l) => own.find((row) => row.locale === l)?.needsReview ?? true);
    titles.set(id, { title, needsReview });
  }
  return titles;
}

/**
 * Banners for the admin's list, newest start first: the current ones (drafts,
 * scheduled, live, ended) or the archived ones. Each says which approved
 * banner hides it, and when, so staff see a clash before it reaches the shop.
 */
export async function listBanners(
  input: { archived?: boolean },
  context: AdminContext & { locale: Locale },
): Promise<AdminBannerRow[]> {
  await authorize(context, 'banners.edit');
  const now = context.now ?? new Date();
  const rows = await getDb()
    .select()
    .from(banners)
    .where(input.archived ? eq(banners.status, 'archived') : ne(banners.status, 'archived'))
    .orderBy(desc(banners.startsAt), desc(banners.id))
    .limit(200);
  const titles = await titlesOf(rows.map((row) => row.id), context.locale);
  const approved = rows.filter((row) => row.status === 'scheduled' && row.override === 'none' && row.endsAt > now);
  return rows.map((row) => ({
    id: row.id,
    occasion: row.occasion,
    status: displayStatus(row, now),
    placement: row.placement,
    priority: row.priority,
    override: row.override,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    title: titles.get(row.id)?.title ?? '',
    needsReview: titles.get(row.id)?.needsReview ?? true,
    hiddenBy:
      row.status === 'scheduled' && row.override === 'none'
        ? approved
            .filter((other) => overlaps(row, other) && outranks(other, row))
            .map((other) => ({
              id: other.id,
              title: titles.get(other.id)?.title ?? '',
              from: other.startsAt > row.startsAt ? other.startsAt : row.startsAt,
              to: other.endsAt < row.endsAt ? other.endsAt : row.endsAt,
            }))
        : [],
  }));
}

export type AdminBanner = BannerRow & {
  displayStatus: BannerDisplayStatus;
  /** Where its button goes in the shop now (null: no link, or its product or category is hidden). */
  linkHref: string | null;
  texts: BannerTexts;
  createdByName: string | null;
  approvedByName: string | null;
};

/** One banner with its texts, for its admin page; null if there is none. */
export async function getAdminBanner(input: { id: unknown }, context: AdminContext): Promise<AdminBanner | null> {
  await authorize(context, 'banners.edit');
  const parsed = id.safeParse(input.id);
  if (!parsed.success) return null;
  const creator = alias(adminUsers, 'creator');
  const approver = alias(adminUsers, 'approver');
  const db = getDb();
  const [found] = await db
    .select({
      banner: banners,
      createdByName: creator.name,
      approvedByName: approver.name,
      categorySlug: categories.slug,
      categoryShown: sql<boolean>`(${categories.deletedAt} IS NULL AND ${categories.isActive})`,
      productSlug: products.slug,
      productShown: sql<boolean>`(${products.deletedAt} IS NULL AND ${products.isActive})`,
    })
    .from(banners)
    .leftJoin(categories, eq(categories.id, banners.linkCategoryId))
    .leftJoin(products, eq(products.id, banners.linkProductId))
    .leftJoin(creator, eq(creator.id, banners.createdBy))
    .leftJoin(approver, eq(approver.id, banners.approvedBy))
    .where(eq(banners.id, parsed.data));
  if (!found) return null;
  const texts = await db.select().from(bannerTranslations).where(eq(bannerTranslations.bannerId, parsed.data));
  return {
    ...found.banner,
    displayStatus: displayStatus(found.banner, context.now ?? new Date()),
    linkHref: bannerHref(found.banner.linkQuery, found.categoryShown ? found.categorySlug : null, found.productShown ? found.productSlug : null),
    createdByName: found.createdByName,
    approvedByName: found.approvedByName,
    texts: Object.fromEntries(
      texts.map((t) => [t.locale, { title: t.title, subtitle: t.subtitle, buttonText: t.buttonText, imageAlt: t.imageAlt, needsReview: t.needsReview }]),
    ),
  };
}

export type LinkOption = { id: number; name: string; isActive: boolean };

/** Products a banner may link to (not deleted), by name in the admin's language. */
export async function listProductOptions(_input: Record<string, never>, context: AdminContext & { locale: Locale }): Promise<LinkOption[]> {
  await authorize(context, 'banners.edit');
  const local = alias(productTranslations, 'local_text');
  const english = alias(productTranslations, 'english_text');
  const rows = await getDb()
    .select({ id: products.id, local: local.name, english: english.name, slug: products.slug, isActive: products.isActive })
    .from(products)
    .leftJoin(local, and(eq(local.productId, products.id), eq(local.locale, context.locale)))
    .leftJoin(english, and(eq(english.productId, products.id), eq(english.locale, 'en')))
    .where(isNull(products.deletedAt))
    .orderBy(asc(products.slug));
  return rows
    .map((row) => ({ id: row.id, name: row.local ?? row.english ?? row.slug, isActive: row.isActive }))
    .sort((a, b) => a.name.localeCompare(b.name, context.locale));
}

export type CopyResult =
  | { status: 'done'; id: number }
  | { status: 'not_found' }
  /** This occasion gets no suggested date (moon-sighted, movable, or custom). */
  | { status: 'not_allowed' }
  /** Its day doesn't exist next year (Pagume 6, 29 February): staff enter the dates. */
  | { status: 'no_date' };

/**
 * "Copy to next year" for a fixed holiday: a new draft with the same texts,
 * picture, place and time of day, on the same day a year later by the
 * occasion's calendar (NEXT_YEAR_RULE). Staff check it; the owner approves it
 * as usual. Nothing is suggested for moon-sighted holidays.
 */
export async function copyBannerToNextYear(input: { id: unknown }, context: AdminContext): Promise<CopyResult> {
  const admin = await authorize(context, 'banners.edit');
  const parsed = id.safeParse(input.id);
  if (!parsed.success) return { status: 'not_found' };
  return getDb().transaction(async (tx): Promise<CopyResult> => {
    const [source] = await tx.select().from(banners).where(eq(banners.id, parsed.data));
    if (!source) return { status: 'not_found' };
    const rule = NEXT_YEAR_RULE[source.occasion];
    if (!rule) return { status: 'not_allowed' };
    const day = sameDayNextYear(localDate(source.startsAt), rule);
    if (!day) return { status: 'no_date' };
    const startsAt = localTimeToUtc(day, localMinuteOfDay(source.startsAt));
    const endsAt = new Date(startsAt.getTime() + (source.endsAt.getTime() - source.startsAt.getTime()));
    const deliverBy = source.deliverBy ? sameDayNextYear(source.deliverBy as ReturnType<typeof localDate>, rule) : null;
    const [created] = await tx
      .insert(banners)
      .values({
        occasion: source.occasion,
        placement: source.placement,
        priority: source.priority,
        theme: source.theme,
        linkCategoryId: source.linkCategoryId,
        linkProductId: source.linkProductId,
        linkQuery: source.linkQuery,
        imageKey: source.imageKey,
        startsAt,
        endsAt,
        deliverBy,
        status: 'draft',
        override: 'none',
        approvedBy: null,
        approvedAt: null,
        reviewNote: null,
        createdBy: admin.id,
        updatedBy: admin.id,
      })
      .returning();
    const texts = await tx.select().from(bannerTranslations).where(eq(bannerTranslations.bannerId, source.id));
    if (texts.length > 0) {
      await tx.insert(bannerTranslations).values(
        texts.map((text) => ({
          bannerId: created.id,
          locale: text.locale,
          title: text.title,
          subtitle: text.subtitle,
          buttonText: text.buttonText,
          imageAlt: text.imageAlt,
          needsReview: text.needsReview,
        })),
      );
    }
    await writeAudit(tx, [
      {
        ...adminActor(admin),
        action: 'banner.copied',
        entityType: 'banner',
        entityId: String(created.id),
        before: { copiedFrom: source.id },
        after: auditView(created),
      },
    ]);
    return { status: 'done', id: created.id };
  });
}

export type BannerPhotoResult =
  | BannerActionResult
  | { status: 'invalid'; problem: 'image_missing' | 'image_type' | 'image_too_large' }
  | { status: 'not_configured' };

/**
 * Adds or replaces a banner's picture (4:3 WebP, src/server/images/process.ts),
 * stored under a new key that is never reused. An approved banner becomes a
 * draft again: the owner approves what the shop will show.
 */
export async function uploadBannerPhoto(
  input: { bannerId: unknown; bytes: Uint8Array | null },
  context: AdminContext & { storage?: ImageStorage },
): Promise<BannerPhotoResult> {
  const admin = await authorize(context, 'banners.edit');
  if (!id.safeParse(input.bannerId).success) return { status: 'not_found' };
  if (!input.bytes || input.bytes.byteLength === 0) return { status: 'invalid', problem: 'image_missing' };
  const storage = context.storage ?? imageStorage();
  if (!storage) return { status: 'not_configured' };
  const photo = await processBannerPhoto(input.bytes);
  if (!photo.ok) return { status: 'invalid', problem: photo.problem };
  const imageKey = `banners/${randomBytes(16).toString('hex')}`;
  for (const file of photo.files) await storage.put(`${imageKey}-${file.width}.webp`, file.body, 'image/webp');
  return changeBanner(input.bannerId, admin, 'banner.photo', () => ({ imageKey, ...UNAPPROVED }), context.now ?? new Date());
}

/** Takes a banner's picture away (its files are kept, like product photos). Unapproves it like any edit. */
export async function removeBannerPhoto(input: { bannerId: unknown }, context: AdminContext): Promise<BannerActionResult> {
  const admin = await authorize(context, 'banners.edit');
  return changeBanner(input.bannerId, admin, 'banner.photo_removed', (before) => (before.imageKey ? { imageKey: null, ...UNAPPROVED } : { refuse: 'not_allowed' }), context.now ?? new Date());
}

const UNAPPROVED = { status: 'draft' as const, approvedBy: null, approvedAt: null };
