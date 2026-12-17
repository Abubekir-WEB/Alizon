import 'server-only';
import { and, asc, eq, gte, inArray, lt, ne } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { isUniqueViolation } from '@/db/connection-error';
import {
  deliverySlots,
  deliverySlotTemplates,
  deliverySlotTemplateZones,
  deliverySlotZones,
  deliveryZones,
  deliveryZoneTranslations,
} from '@/db/schema';
import { addDays, type LocalDate, localDate, localEndMinute, localMinuteOfDay, localTimeToUtc } from '@/lib/addis-time';
import {
  CAPACITY_MAX,
  CUTOFF_MAX,
  checkSlotTimes,
  checkZoneText,
  type DeliveryFieldProblem,
  parseWholeNumber,
  type SlotTimesField,
  type ZoneFieldName,
} from '@/lib/delivery-fields';
import { orderingClosesAt } from '@/lib/delivery-rules';
import { buildSearchText } from '@/lib/search-normalize';
import { type Tx, writeAudit } from '../audit';
import { generateDeliverySlots, placesTakenSql } from '../delivery';
import { type AdminContext, adminActor, authorize } from './auth';

// Delivery areas, delivery times and the weekly template for the owner
// (Milestone 4, delivery.manage). Areas are never deleted (orders and times
// point at them): an area that is no longer served is hidden. Times are never
// deleted either (orders point at them): one is closed instead. Every change
// is audited in its transaction. Fees and minimums are integer santim.

const LOCALES = ['en', 'am', 'om'] as const;
type ZoneLocale = (typeof LOCALES)[number];
const idSchema = z.coerce.number().int().positive().max(2_147_483_647);

export type FieldErrors<F extends string> = Partial<Record<F, DeliveryFieldProblem | 'slug_taken' | 'time_taken' | 'zones_missing' | 'date_invalid' | 'in_past'>>;

/** A date typed as YYYY-MM-DD that exists in the calendar. */
export function isLocalDate(text: unknown): text is LocalDate {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const [year, month, day] = text.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day && year >= 2000 && year < 2200;
}

/** Ids from a form's checkboxes, without repeats; null if one isn't an id. */
function parseIds(values: unknown): number[] | null {
  const list = Array.isArray(values) ? values : values === undefined || values === '' ? [] : [values];
  const ids: number[] = [];
  for (const value of list) {
    const parsed = idSchema.safeParse(value);
    if (!parsed.success) return null;
    if (!ids.includes(parsed.data)) ids.push(parsed.data);
  }
  return ids.sort((a, b) => a - b);
}

/** The areas with these ids, share-locked so none changes while a time is saved; null if one is missing. */
async function lockZones(tx: Tx, ids: number[]): Promise<boolean> {
  if (ids.length === 0) return false;
  const found = await tx
    .select({ id: deliveryZones.id })
    .from(deliveryZones)
    .where(inArray(deliveryZones.id, ids))
    .for('share');
  return found.length === ids.length;
}

// ---------------------------------------------------------------- Areas

export type AdminZone = {
  id: number;
  slug: string;
  feeSantim: number;
  minimumOrderSantim: number;
  freeDeliveryOverSantim: number | null;
  aliases: string;
  notes: string | null;
  sortOrder: number;
  isActive: boolean;
  translations: Partial<Record<ZoneLocale, { name: string; neighborhoods: string; needsReview: boolean }>>;
};

/** An area for a time's form: its name in the admin's language (English when missing). */
export type ZoneOption = { id: number; name: string; isActive: boolean };

export async function listAdminZones(
  _input: Record<string, never>,
  context: AdminContext,
): Promise<AdminZone[]> {
  await authorize(context, 'delivery.manage');
  const db = getDb();
  const zones = await db.select().from(deliveryZones).orderBy(asc(deliveryZones.sortOrder), asc(deliveryZones.id));
  const texts = await db.select().from(deliveryZoneTranslations);
  return zones.map((zone) => ({
    id: zone.id,
    slug: zone.slug,
    feeSantim: zone.feeSantim,
    minimumOrderSantim: zone.minimumOrderSantim,
    freeDeliveryOverSantim: zone.freeDeliveryOverSantim,
    aliases: zone.searchAliases,
    notes: zone.notes,
    sortOrder: zone.sortOrder,
    isActive: zone.isActive,
    translations: Object.fromEntries(
      texts
        .filter((text) => text.zoneId === zone.id)
        .map((text) => [text.locale, { name: text.name, neighborhoods: text.neighborhoods, needsReview: text.needsReview }]),
    ),
  }));
}

async function zoneOptions(locale: string): Promise<ZoneOption[]> {
  const db = getDb();
  const zones = await db
    .select({ id: deliveryZones.id, isActive: deliveryZones.isActive })
    .from(deliveryZones)
    .orderBy(asc(deliveryZones.sortOrder), asc(deliveryZones.id));
  const texts = await db
    .select({ zoneId: deliveryZoneTranslations.zoneId, locale: deliveryZoneTranslations.locale, name: deliveryZoneTranslations.name })
    .from(deliveryZoneTranslations);
  return zones.map((zone) => {
    const own = texts.find((text) => text.zoneId === zone.id && text.locale === locale);
    const english = texts.find((text) => text.zoneId === zone.id && text.locale === 'en');
    return { id: zone.id, name: own?.name ?? english?.name ?? String(zone.id), isActive: zone.isActive };
  });
}

export type ZoneInput = {
  id?: string;
  slug: string;
  nameEn: string;
  nameAm: string;
  nameOm: string;
  neighborhoodsEn: string;
  neighborhoodsAm: string;
  neighborhoodsOm: string;
  fee: string;
  minimumOrder: string;
  freeDelivery: string;
  aliases: string;
  notes: string;
  sortOrder: string;
  isActive: boolean;
  reviewedAm: boolean;
  reviewedOm: boolean;
};

export type SaveResult<F extends string> =
  | { status: 'saved'; id: number }
  | { status: 'invalid'; fieldErrors: FieldErrors<F> }
  | { status: 'not_found' }
  | { status: 'not_allowed' };

const text = z.string().max(4000);
const zoneInputSchema = z.object({
  id: z.string().max(12).optional(),
  slug: text,
  nameEn: text,
  nameAm: text,
  nameOm: text,
  neighborhoodsEn: text,
  neighborhoodsAm: text,
  neighborhoodsOm: text,
  fee: text,
  minimumOrder: text,
  freeDelivery: text,
  aliases: text,
  notes: text,
  sortOrder: text,
  isActive: z.boolean(),
  reviewedAm: z.boolean(),
  reviewedOm: z.boolean(),
});

/**
 * Adds an area or changes one: names and neighborhoods in three languages,
 * the delivery fee and minimum order. The shop's checkout reads them from the
 * database for every order, so a change applies to the next order placed.
 */
export async function saveZone(input: unknown, context: AdminContext): Promise<SaveResult<ZoneFieldName | 'sortOrder'>> {
  const admin = await authorize(context, 'delivery.manage');
  const parsed = zoneInputSchema.safeParse(input);
  if (!parsed.success) return { status: 'invalid', fieldErrors: { nameEn: 'required' } };
  const data = parsed.data;
  const id = data.id ? Number(data.id) : null;
  if (id !== null && (!Number.isSafeInteger(id) || id <= 0)) return { status: 'not_found' };
  const checked = checkZoneText(data);
  const sortOrder = data.sortOrder.trim() === '' ? 0 : parseWholeNumber(data.sortOrder, 99_999);
  const fieldErrors: FieldErrors<ZoneFieldName | 'sortOrder'> = checked.ok ? {} : { ...checked.fieldErrors };
  if (sortOrder === null) fieldErrors.sortOrder = 'number_invalid';
  if (!checked.ok || sortOrder === null) return { status: 'invalid', fieldErrors };
  const values = checked.values;
  const row = {
    slug: values.slug,
    feeSantim: values.feeSantim,
    minimumOrderSantim: values.minimumOrderSantim,
    freeDeliveryOverSantim: values.freeDeliveryOverSantim,
    searchAliases: values.aliases,
    searchText: buildSearchText([
      ...LOCALES.flatMap((locale) => [values.names[locale], values.neighborhoods[locale]]),
      values.aliases,
    ]),
    notes: values.notes,
    sortOrder,
    isActive: data.isActive,
  };
  const audited = (zone: typeof row, names: Record<string, string | null>) => ({
    slug: zone.slug,
    feeSantim: zone.feeSantim,
    minimumOrderSantim: zone.minimumOrderSantim,
    freeDeliveryOverSantim: zone.freeDeliveryOverSantim,
    isActive: zone.isActive,
    sortOrder: zone.sortOrder,
    names,
  });

  try {
    return await getDb().transaction(async (tx): Promise<SaveResult<ZoneFieldName | 'sortOrder'>> => {
      const [taken] = await tx
        .select({ id: deliveryZones.id })
        .from(deliveryZones)
        .where(and(eq(deliveryZones.slug, values.slug), id === null ? undefined : ne(deliveryZones.id, id)));
      if (taken) return { status: 'invalid', fieldErrors: { slug: 'slug_taken' } };
      let zoneId: number;
      let before: unknown = null;
      if (id === null) {
        const [created] = await tx.insert(deliveryZones).values(row).returning({ id: deliveryZones.id });
        zoneId = created.id;
      } else {
        const [old] = await tx.select().from(deliveryZones).where(eq(deliveryZones.id, id)).for('update');
        if (!old) return { status: 'not_found' };
        const oldNames = await tx
          .select({ locale: deliveryZoneTranslations.locale, name: deliveryZoneTranslations.name })
          .from(deliveryZoneTranslations)
          .where(eq(deliveryZoneTranslations.zoneId, id));
        before = audited({ ...row, ...old }, Object.fromEntries(oldNames.map((name) => [name.locale, name.name])));
        await tx.update(deliveryZones).set(row).where(eq(deliveryZones.id, id));
        zoneId = id;
      }
      for (const locale of LOCALES) {
        const name = values.names[locale];
        if (!name) {
          await tx
            .delete(deliveryZoneTranslations)
            .where(and(eq(deliveryZoneTranslations.zoneId, zoneId), eq(deliveryZoneTranslations.locale, locale)));
          continue;
        }
        const needsReview = locale === 'en' ? false : !(locale === 'am' ? data.reviewedAm : data.reviewedOm);
        const neighborhoods = values.neighborhoods[locale];
        await tx
          .insert(deliveryZoneTranslations)
          .values({ zoneId, locale, name, neighborhoods, needsReview })
          .onConflictDoUpdate({
            target: [deliveryZoneTranslations.zoneId, deliveryZoneTranslations.locale],
            set: { name, neighborhoods, needsReview, updatedAt: new Date() },
          });
      }
      await writeAudit(tx, [
        {
          ...adminActor(admin),
          action: id === null ? 'delivery_zone.created' : 'delivery_zone.updated',
          entityType: 'delivery_zone',
          entityId: String(zoneId),
          before,
          after: audited(row, values.names),
        },
      ]);
      return { status: 'saved', id: zoneId };
    });
  } catch (error) {
    if (isUniqueViolation(error, 'delivery_zones_slug_unique')) {
      return { status: 'invalid', fieldErrors: { slug: 'slug_taken' } };
    }
    throw error;
  }
}

// ---------------------------------------------------------------- Times

export type AdminSlot = {
  id: number;
  startsAt: Date;
  endsAt: Date;
  date: LocalDate;
  startMinute: number;
  endMinute: number;
  capacity: number;
  cutoffMinutes: number;
  isActive: boolean;
  /** Made from the weekly template (false: added by hand). */
  fromTemplate: boolean;
  zoneIds: number[];
  placesTaken: number;
  /** Orders can no longer choose it (its cutoff has passed). */
  closed: boolean;
};

export type SlotDay = { date: LocalDate; slots: AdminSlot[]; zones: ZoneOption[] };

/** One Addis Ababa day's delivery times (today when `date` isn't one), with the places taken in each. */
export async function listAdminSlots(input: { date?: unknown }, context: AdminContext & { locale: string }): Promise<SlotDay> {
  await authorize(context, 'delivery.manage');
  const now = context.now ?? new Date();
  const date = isLocalDate(input.date) ? input.date : localDate(now);
  const db = getDb();
  const rows = await db
    .select({
      id: deliverySlots.id,
      startsAt: deliverySlots.startsAt,
      endsAt: deliverySlots.endsAt,
      capacity: deliverySlots.capacity,
      cutoffMinutes: deliverySlots.cutoffMinutes,
      isActive: deliverySlots.isActive,
      templateId: deliverySlots.templateId,
      placesTaken: placesTakenSql(deliverySlots.id, now),
    })
    .from(deliverySlots)
    .where(and(gte(deliverySlots.startsAt, localTimeToUtc(date, 0)), lt(deliverySlots.startsAt, localTimeToUtc(addDays(date, 1), 0))))
    .orderBy(asc(deliverySlots.startsAt), asc(deliverySlots.id));
  const links =
    rows.length === 0
      ? []
      : await db
          .select()
          .from(deliverySlotZones)
          .where(
            inArray(
              deliverySlotZones.slotId,
              rows.map((row) => row.id),
            ),
          );
  return {
    date,
    zones: await zoneOptions(context.locale),
    slots: rows.map((row) => ({
      id: row.id,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      date: localDate(row.startsAt),
      startMinute: localMinuteOfDay(row.startsAt),
      endMinute: localEndMinute(row.startsAt, row.endsAt),
      capacity: row.capacity,
      cutoffMinutes: row.cutoffMinutes,
      isActive: row.isActive,
      fromTemplate: row.templateId !== null,
      zoneIds: links.filter((link) => link.slotId === row.id).map((link) => link.zoneId).sort((a, b) => a - b),
      placesTaken: row.placesTaken,
      closed: now.getTime() >= orderingClosesAt(row).getTime(),
    })),
  };
}

export type SlotFieldName = SlotTimesField | 'date' | 'zones';

const slotInputSchema = z.object({
  id: z.string().max(12).optional(),
  date: z.string().max(20).optional(),
  startTime: z.string().max(20).optional(),
  endTime: z.string().max(20).optional(),
  capacity: z.string().max(20),
  cutoffMinutes: z.string().max(20),
  isActive: z.boolean(),
  zoneIds: z.unknown(),
});

/**
 * Adds a delivery time by hand (a date, clock times, capacity, cutoff, the
 * areas it serves), or changes one: its capacity, cutoff, areas and whether
 * it is open. A time's date and clock times stay as they are once made,
 * because orders already show them. Lowering the capacity never cancels
 * orders: the time just takes no more until places free up. The slot row is
 * locked as checkout locks it when an order takes a place.
 */
export async function saveSlot(input: unknown, context: AdminContext): Promise<SaveResult<SlotFieldName>> {
  const admin = await authorize(context, 'delivery.manage');
  const now = context.now ?? new Date();
  const parsed = slotInputSchema.safeParse(input);
  if (!parsed.success) return { status: 'invalid', fieldErrors: { capacity: 'required' } };
  const data = parsed.data;
  const id = data.id ? Number(data.id) : null;
  if (id !== null && (!Number.isSafeInteger(id) || id <= 0)) return { status: 'not_found' };
  const zoneIds = parseIds(data.zoneIds);
  const fieldErrors: FieldErrors<SlotFieldName> = {};
  if (!zoneIds || zoneIds.length === 0) fieldErrors.zones = 'zones_missing';

  if (id === null) {
    const checked = checkSlotTimes({
      startTime: data.startTime ?? '',
      endTime: data.endTime ?? '',
      capacity: data.capacity,
      cutoffMinutes: data.cutoffMinutes,
    });
    if (!checked.ok) Object.assign(fieldErrors, checked.fieldErrors);
    if (!isLocalDate(data.date)) fieldErrors.date = data.date ? 'date_invalid' : 'required';
    else if (data.date < localDate(now)) fieldErrors.date = 'in_past';
    if (!checked.ok || Object.keys(fieldErrors).length > 0 || !isLocalDate(data.date) || !zoneIds) {
      return { status: 'invalid', fieldErrors };
    }
    const startsAt = localTimeToUtc(data.date, checked.values.startMinute);
    const endsAt = localTimeToUtc(data.date, checked.values.endMinute);
    if (startsAt.getTime() <= now.getTime()) return { status: 'invalid', fieldErrors: { startTime: 'in_past' } };
    return getDb().transaction(async (tx): Promise<SaveResult<SlotFieldName>> => {
      if (!(await lockZones(tx, zoneIds))) return { status: 'invalid', fieldErrors: { zones: 'zones_missing' } };
      const row = {
        startsAt,
        endsAt,
        capacity: checked.values.capacity,
        cutoffMinutes: checked.values.cutoffMinutes,
        isActive: data.isActive,
      };
      const [created] = await tx.insert(deliverySlots).values(row).returning({ id: deliverySlots.id });
      await tx.insert(deliverySlotZones).values(zoneIds.map((zoneId) => ({ slotId: created.id, zoneId })));
      await writeAudit(tx, [
        {
          ...adminActor(admin),
          action: 'delivery_slot.created',
          entityType: 'delivery_slot',
          entityId: String(created.id),
          before: null,
          after: { ...row, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), zoneIds },
        },
      ]);
      return { status: 'saved', id: created.id };
    });
  }

  const capacity = parseWholeNumber(data.capacity, CAPACITY_MAX);
  if (capacity === null) fieldErrors.capacity = data.capacity.trim() ? 'number_invalid' : 'required';
  const cutoffMinutes = parseWholeNumber(data.cutoffMinutes, CUTOFF_MAX);
  if (cutoffMinutes === null) fieldErrors.cutoffMinutes = data.cutoffMinutes.trim() ? 'number_invalid' : 'required';
  if (capacity === null || cutoffMinutes === null || !zoneIds || Object.keys(fieldErrors).length > 0) {
    return { status: 'invalid', fieldErrors };
  }
  return getDb().transaction(async (tx): Promise<SaveResult<SlotFieldName>> => {
    const [before] = await tx.select().from(deliverySlots).where(eq(deliverySlots.id, id)).for('update');
    if (!before) return { status: 'not_found' };
    if (before.endsAt.getTime() <= now.getTime()) return { status: 'not_allowed' };
    if (!(await lockZones(tx, zoneIds))) return { status: 'invalid', fieldErrors: { zones: 'zones_missing' } };
    const zonesBefore = await tx
      .select({ zoneId: deliverySlotZones.zoneId })
      .from(deliverySlotZones)
      .where(eq(deliverySlotZones.slotId, id));
    const change = { capacity, cutoffMinutes, isActive: data.isActive };
    await tx.update(deliverySlots).set(change).where(eq(deliverySlots.id, id));
    await tx.delete(deliverySlotZones).where(eq(deliverySlotZones.slotId, id));
    await tx.insert(deliverySlotZones).values(zoneIds.map((zoneId) => ({ slotId: id, zoneId })));
    await writeAudit(tx, [
      {
        ...adminActor(admin),
        action: 'delivery_slot.updated',
        entityType: 'delivery_slot',
        entityId: String(id),
        before: {
          capacity: before.capacity,
          cutoffMinutes: before.cutoffMinutes,
          isActive: before.isActive,
          zoneIds: zonesBefore.map((zone) => zone.zoneId).sort((a, b) => a - b),
        },
        after: { ...change, zoneIds },
      },
    ]);
    return { status: 'saved', id };
  });
}

// ---------------------------------------------------------------- Weekly template

export type AdminSlotTemplate = {
  id: number;
  weekday: number;
  startMinute: number;
  endMinute: number;
  capacity: number;
  cutoffMinutes: number;
  isActive: boolean;
  zoneIds: number[];
};

export async function listSlotTemplates(
  _input: Record<string, never>,
  context: AdminContext & { locale: string },
): Promise<{ templates: AdminSlotTemplate[]; zones: ZoneOption[] }> {
  await authorize(context, 'delivery.manage');
  const db = getDb();
  const rows = await db
    .select()
    .from(deliverySlotTemplates)
    .orderBy(asc(deliverySlotTemplates.weekday), asc(deliverySlotTemplates.startMinute), asc(deliverySlotTemplates.id));
  const links = await db.select().from(deliverySlotTemplateZones);
  return {
    zones: await zoneOptions(context.locale),
    templates: rows.map((row) => ({
      id: row.id,
      weekday: row.weekday,
      startMinute: row.startMinute,
      endMinute: row.endMinute,
      capacity: row.capacity,
      cutoffMinutes: row.cutoffMinutes,
      isActive: row.isActive,
      zoneIds: links.filter((link) => link.templateId === row.id).map((link) => link.zoneId).sort((a, b) => a - b),
    })),
  };
}

export type TemplateFieldName = SlotTimesField | 'weekday' | 'zones';

const templateInputSchema = z.object({
  id: z.string().max(12).optional(),
  weekday: z.string().max(4),
  startTime: z.string().max(20),
  endTime: z.string().max(20),
  capacity: z.string().max(20),
  cutoffMinutes: z.string().max(20),
  isActive: z.boolean(),
  zoneIds: z.unknown(),
});

/**
 * Adds or changes a weekly time ("every Monday 09:00-11:00, 10 orders").
 * Times already made from it keep what they had; the next "make times" run
 * (the daily job, or the button) uses the new values for days not made yet.
 */
export async function saveSlotTemplate(input: unknown, context: AdminContext): Promise<SaveResult<TemplateFieldName>> {
  const admin = await authorize(context, 'delivery.manage');
  const parsed = templateInputSchema.safeParse(input);
  if (!parsed.success) return { status: 'invalid', fieldErrors: { weekday: 'required' } };
  const data = parsed.data;
  const id = data.id ? Number(data.id) : null;
  if (id !== null && (!Number.isSafeInteger(id) || id <= 0)) return { status: 'not_found' };
  const fieldErrors: FieldErrors<TemplateFieldName> = {};
  const weekday = /^[1-7]$/.test(data.weekday.trim()) ? Number(data.weekday.trim()) : null;
  if (weekday === null) fieldErrors.weekday = 'required';
  const checked = checkSlotTimes(data);
  if (!checked.ok) Object.assign(fieldErrors, checked.fieldErrors);
  else if (checked.values.capacity === 0) fieldErrors.capacity = 'number_invalid';
  const zoneIds = parseIds(data.zoneIds);
  if (!zoneIds || zoneIds.length === 0) fieldErrors.zones = 'zones_missing';
  if (weekday === null || !checked.ok || !zoneIds || Object.keys(fieldErrors).length > 0) {
    return { status: 'invalid', fieldErrors };
  }
  const row = { weekday, ...checked.values, isActive: data.isActive };

  try {
    return await getDb().transaction(async (tx): Promise<SaveResult<TemplateFieldName>> => {
      if (!(await lockZones(tx, zoneIds))) return { status: 'invalid', fieldErrors: { zones: 'zones_missing' } };
      let templateId: number;
      let before: unknown = null;
      if (id === null) {
        const [created] = await tx.insert(deliverySlotTemplates).values(row).returning({ id: deliverySlotTemplates.id });
        templateId = created.id;
      } else {
        const [old] = await tx.select().from(deliverySlotTemplates).where(eq(deliverySlotTemplates.id, id)).for('update');
        if (!old) return { status: 'not_found' };
        const oldZones = await tx
          .select({ zoneId: deliverySlotTemplateZones.zoneId })
          .from(deliverySlotTemplateZones)
          .where(eq(deliverySlotTemplateZones.templateId, id));
        before = {
          weekday: old.weekday,
          startMinute: old.startMinute,
          endMinute: old.endMinute,
          capacity: old.capacity,
          cutoffMinutes: old.cutoffMinutes,
          isActive: old.isActive,
          zoneIds: oldZones.map((zone) => zone.zoneId).sort((a, b) => a - b),
        };
        await tx.update(deliverySlotTemplates).set(row).where(eq(deliverySlotTemplates.id, id));
        await tx.delete(deliverySlotTemplateZones).where(eq(deliverySlotTemplateZones.templateId, id));
        templateId = id;
      }
      await tx.insert(deliverySlotTemplateZones).values(zoneIds.map((zoneId) => ({ templateId, zoneId })));
      await writeAudit(tx, [
        {
          ...adminActor(admin),
          action: id === null ? 'delivery_template.created' : 'delivery_template.updated',
          entityType: 'delivery_template',
          entityId: String(templateId),
          before,
          after: { ...row, zoneIds },
        },
      ]);
      return { status: 'saved', id: templateId };
    });
  } catch (error) {
    if (isUniqueViolation(error, 'delivery_slot_templates_time_unique')) {
      return { status: 'invalid', fieldErrors: { startTime: 'time_taken' } };
    }
    throw error;
  }
}

/** Removes a weekly time. Times made from it stay, with their orders. */
export async function deleteSlotTemplate(input: { id: unknown }, context: AdminContext): Promise<{ status: 'done' | 'not_found' }> {
  const admin = await authorize(context, 'delivery.manage');
  const id = idSchema.safeParse(input.id);
  if (!id.success) return { status: 'not_found' };
  return getDb().transaction(async (tx) => {
    const [old] = await tx.select().from(deliverySlotTemplates).where(eq(deliverySlotTemplates.id, id.data)).for('update');
    if (!old) return { status: 'not_found' as const };
    await tx.delete(deliverySlotTemplates).where(eq(deliverySlotTemplates.id, id.data));
    await writeAudit(tx, [
      {
        ...adminActor(admin),
        action: 'delivery_template.deleted',
        entityType: 'delivery_template',
        entityId: String(id.data),
        before: {
          weekday: old.weekday,
          startMinute: old.startMinute,
          endMinute: old.endMinute,
          capacity: old.capacity,
          cutoffMinutes: old.cutoffMinutes,
          isActive: old.isActive,
        },
        after: null,
      },
    ]);
    return { status: 'done' as const };
  });
}

/** Makes the coming days' times from the weekly template now (what the daily job does). */
export async function makeSlotsNow(_input: Record<string, never>, context: AdminContext): Promise<{ created: number }> {
  const admin = await authorize(context, 'delivery.manage');
  const result = await generateDeliverySlots({}, { now: context.now });
  await getDb().transaction((tx) =>
    writeAudit(tx, [
      {
        ...adminActor(admin),
        action: 'delivery_slots.generated',
        entityType: 'delivery_slot',
        entityId: 'template',
        before: null,
        after: { created: result.created },
      },
    ]),
  );
  return result;
}
