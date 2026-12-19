import 'server-only';
import { and, asc, eq, getTableName, gt, lt, type SQL, sql } from 'drizzle-orm';
import { alias, type AnyPgColumn } from 'drizzle-orm/pg-core';
import type { Locale } from 'next-intl';
import { z } from 'zod';
import { type Db, getDb } from '@/db/client';
import { generateSlots } from '@/db/delivery-slots';
import { deliverySlots, deliverySlotZones, deliveryZones, deliveryZoneTranslations, orders } from '@/db/schema';
import { routing } from '@/i18n/routing';
import { type LocalDate, localDate, localEndMinute, localMinuteOfDay } from '@/lib/addis-time';
import { PLACE_HOLDING_STATUSES } from '@/lib/order-status';
import { availableSlots, orderingClosesAt, SLOT_DAYS_AHEAD, shownDaysEnd } from '@/lib/delivery-rules';
import { searchTokens } from '@/lib/search-normalize';
import type { Tx } from './audit';

// Delivery areas and time slots (Milestone 3): what the cart, the checkout and,
// later, the voice assistant offer. Every fee and minimum comes from the
// database; placeOrder() (./checkout.ts) checks the area and slot again when
// the order is saved, and reserves the place.

export type DeliveryZone = {
  id: number;
  slug: string;
  /** In the shopper's language (English when not translated yet). */
  name: string;
  /** The neighborhoods it covers, as shoppers read them. */
  neighborhoods: string;
  feeSantim: number;
  minimumOrderSantim: number;
  /** Delivery is free from this items subtotal on; null: never free. */
  freeDeliveryOverSantim: number | null;
};

/** A zone as the server uses it: also its English name (orders keep it for staff) and search text. */
export type DeliveryZoneRow = DeliveryZone & { nameEn: string; searchText: string };

export type DeliverySlotOption = {
  id: number;
  /** UTC instants, ISO 8601. */
  startsAt: string;
  endsAt: string;
  /** The Addis Ababa date, and clock times as minutes after midnight (end: up to 1440). */
  date: LocalDate;
  startMinute: number;
  endMinute: number;
  /** Orders the slot can still take. */
  placesLeft: number;
  /** When it stops taking orders (its cutoff), ISO 8601. */
  closesAt: string;
};

const localeContext = z.object({ locale: z.enum(routing.locales) });
const idSchema = z.coerce.number().int().positive().max(2_147_483_647);

/**
 * The active delivery areas in display order, or the one with `zoneId`. With
 * `lock`, the area rows stay share-locked until the transaction ends, so the
 * fee can't change while an order is saved.
 */
export async function loadDeliveryZones(
  db: Db | Tx,
  locale: Locale,
  { zoneId, lock = false }: { zoneId?: number; lock?: boolean } = {},
): Promise<DeliveryZoneRow[]> {
  const local = alias(deliveryZoneTranslations, 'local_zone_text');
  const english = alias(deliveryZoneTranslations, 'english_zone_text');
  const query = db
    .select({
      id: deliveryZones.id,
      slug: deliveryZones.slug,
      name: sql<string>`coalesce(${local.name}, ${english.name})`,
      nameEn: english.name,
      neighborhoods: sql<string>`coalesce(nullif(${local.neighborhoods}, ''), ${english.neighborhoods})`,
      feeSantim: deliveryZones.feeSantim,
      minimumOrderSantim: deliveryZones.minimumOrderSantim,
      freeDeliveryOverSantim: deliveryZones.freeDeliveryOverSantim,
      searchText: deliveryZones.searchText,
    })
    .from(deliveryZones)
    .innerJoin(english, and(eq(english.zoneId, deliveryZones.id), eq(english.locale, routing.defaultLocale)))
    .leftJoin(local, and(eq(local.zoneId, deliveryZones.id), eq(local.locale, locale)))
    .where(and(eq(deliveryZones.isActive, true), zoneId === undefined ? undefined : eq(deliveryZones.id, zoneId)))
    .orderBy(asc(deliveryZones.sortOrder), asc(deliveryZones.id));
  return lock ? query.for('share', { of: deliveryZones }) : query;
}

/** Leaves out what shoppers don't see. */
export function publicZone({
  id,
  slug,
  name,
  neighborhoods,
  feeSantim,
  minimumOrderSantim,
  freeDeliveryOverSantim,
}: DeliveryZoneRow): DeliveryZone {
  return { id, slug, name, neighborhoods, feeSantim, minimumOrderSantim, freeDeliveryOverSantim };
}

/** The delivery areas a shopper can choose from, in display order. */
export async function listDeliveryZones(_input: Record<string, never>, context: { locale: Locale }): Promise<DeliveryZone[]> {
  const { locale } = localeContext.parse(context);
  return (await loadDeliveryZones(getDb(), locale)).map(publicZone);
}

export type ChooseZoneResult =
  | { status: 'chosen'; zone: DeliveryZone }
  /** The neighborhood's name is in more than one area: the shopper picks one of these. */
  | { status: 'several'; zones: DeliveryZone[] }
  /** No area has a neighborhood with that name. */
  | { status: 'not_found' }
  /** No such area, or it is no longer served. */
  | { status: 'unavailable' }
  /** Neither an area nor a neighborhood name. */
  | { status: 'invalid' };

/**
 * Picks the shopper's delivery area: by its id (from the list), or by the
 * name of a neighborhood in it, in any language and the usual spellings
 * (src/lib/search-normalize.ts). Every word typed must match.
 */
export async function chooseDeliveryZone(
  input: { zoneId?: unknown; neighborhood?: unknown },
  context: { locale: Locale },
): Promise<ChooseZoneResult> {
  const { locale } = localeContext.parse(context);
  const zoneId = idSchema.safeParse(input.zoneId);
  const tokens = zoneId.success ? [] : searchTokens(z.string().max(200).catch('').parse(input.neighborhood ?? ''));
  if (!zoneId.success && tokens.length === 0) return { status: 'invalid' };

  const zones = await loadDeliveryZones(getDb(), locale);
  if (zoneId.success) {
    const zone = zones.find((candidate) => candidate.id === zoneId.data);
    return zone ? { status: 'chosen', zone: publicZone(zone) } : { status: 'unavailable' };
  }
  const matches = zones.filter((zone) => tokens.every((token) => zone.searchText.includes(token)));
  if (matches.length === 0) return { status: 'not_found' };
  if (matches.length === 1) return { status: 'chosen', zone: publicZone(matches[0]) };
  return { status: 'several', zones: matches.map(publicZone) };
}

/** `('paid', 'packing', ...)`: fixed values, so written into the SQL as they are. */
const PLACE_HOLDING_SQL = sql.raw(`(${PLACE_HOLDING_STATUSES.map((status) => `'${status}'`).join(', ')})`);

/**
 * How many orders hold a place in the slot `slotId` at `now`: paid ones (also
 * packed, on their way and delivered), and unpaid ones not past their `expires_at`. holdsSlotPlace() in
 * src/lib/delivery-rules.ts is the same rule; a slot is full when this count
 * reaches its capacity.
 */
export function placesTakenSql(slotId: AnyPgColumn | number, now: Date): SQL<number> {
  // Spelled out with its table: Drizzle leaves column names bare in a query on
  // one table, and a bare "id" here would mean the order's id.
  const slot =
    typeof slotId === 'number' ? sql`${slotId}` : sql`${sql.identifier(getTableName(slotId.table))}.${sql.identifier(slotId.name)}`;
  return sql<number>`(
    SELECT count(*)::int FROM ${orders}
    WHERE ${orders.deliverySlotId} = ${slot}
      AND (${orders.status} IN ${PLACE_HOLDING_SQL}
        OR (${orders.status} IN ('pending_payment', 'awaiting_delivery_payment')
          AND (${orders.expiresAt} IS NULL OR ${orders.expiresAt} > ${now.toISOString()}::timestamptz)))
  )`;
}

/**
 * Whether the slot can take no more orders at `now`: it has started (a payment
 * that arrives later can't be delivered then), or its places are taken. Locks
 * the slot row first, as checkout does, so the count sees every order saved
 * before. For an order that no longer holds its place (past its payment time).
 */
export async function slotHasNoRoom(tx: Tx, slotId: number, now: Date): Promise<boolean> {
  const [slot] = await tx
    .select({ capacity: deliverySlots.capacity, startsAt: deliverySlots.startsAt })
    .from(deliverySlots)
    .where(eq(deliverySlots.id, slotId))
    .for('update');
  if (!slot || slot.startsAt.getTime() <= now.getTime()) return true;
  const taken = await tx.execute<{ places_taken: number }>(sql`SELECT ${placesTakenSql(slotId, now)} AS places_taken`);
  return Number(taken.rows[0]?.places_taken ?? 0) >= slot.capacity;
}

export type DeliveryOptions = { zone: DeliveryZone; slots: DeliverySlotOption[] };

/**
 * The delivery times a shopper in the area `zoneId` can choose now (today and
 * the next 6 days, Addis Ababa dates), earliest first: active, before their
 * cutoff, serving the area and not full. Null when the area isn't served.
 */
export async function getDeliveryOptions(
  input: { zoneId: unknown },
  context: { locale: Locale; now?: Date },
): Promise<DeliveryOptions | null> {
  const { locale } = localeContext.parse(context);
  const now = context.now ?? new Date();
  const zoneId = idSchema.safeParse(input.zoneId);
  if (!zoneId.success) return null;

  const db = getDb();
  const [zone] = await loadDeliveryZones(db, locale, { zoneId: zoneId.data });
  if (!zone) return null;
  const rows = await db
    .select({
      id: deliverySlots.id,
      startsAt: deliverySlots.startsAt,
      endsAt: deliverySlots.endsAt,
      capacity: deliverySlots.capacity,
      cutoffMinutes: deliverySlots.cutoffMinutes,
      isActive: deliverySlots.isActive,
      placesTaken: placesTakenSql(deliverySlots.id, now),
    })
    .from(deliverySlots)
    .innerJoin(
      deliverySlotZones,
      and(eq(deliverySlotZones.slotId, deliverySlots.id), eq(deliverySlotZones.zoneId, zone.id)),
    )
    .where(
      and(eq(deliverySlots.isActive, true), gt(deliverySlots.startsAt, now), lt(deliverySlots.startsAt, shownDaysEnd(now))),
    )
    .orderBy(asc(deliverySlots.startsAt), asc(deliverySlots.id));

  const open = availableSlots(
    rows.map((row) => ({ ...row, zoneIds: [zone.id] })),
    { zoneId: zone.id, now },
  );
  return {
    zone: publicZone(zone),
    slots: open.map((slot) => ({
      id: slot.id,
      startsAt: slot.startsAt.toISOString(),
      endsAt: slot.endsAt.toISOString(),
      date: localDate(slot.startsAt),
      startMinute: localMinuteOfDay(slot.startsAt),
      endMinute: localEndMinute(slot.startsAt, slot.endsAt),
      placesLeft: slot.capacity - slot.placesTaken,
      closesAt: orderingClosesAt(slot).toISOString(),
    })),
  };
}

/** `today`: the Addis Ababa date when this was worked out (for "Today" and "Tomorrow"). */
export type NextDelivery = { zoneName: string; slot: DeliverySlotOption | null; today: LocalDate };

/**
 * The delivery promise (Milestone 8.6): the first delivery time a shopper in
 * the area `zoneId` can still choose, or no slot when none is open in the
 * days shown. Null when the area isn't served. Pages use the cached wrapper.
 */
export async function nextDelivery(
  input: { zoneId: unknown },
  context: { locale: Locale; now?: Date },
): Promise<NextDelivery | null> {
  const now = context.now ?? new Date();
  const options = await getDeliveryOptions(input, { ...context, now });
  return options && { zoneName: options.zone.name, slot: options.slots[0] ?? null, today: localDate(now) };
}

/**
 * For a holiday banner's "order before … for delivery by" line: the last
 * delivery time on or before `date` that a shopper in the area can still
 * choose (no slot: none left in the days shown). Null when the area isn't
 * served. Pages use the cached wrapper.
 */
export async function lastDeliveryBy(
  input: { zoneId: unknown; date: LocalDate },
  context: { locale: Locale; now?: Date },
): Promise<NextDelivery | null> {
  const now = context.now ?? new Date();
  const options = await getDeliveryOptions(input, { ...context, now });
  if (!options) return null;
  const before = options.slots.filter((slot) => slot.date <= input.date);
  return { zoneName: options.zone.name, slot: before.at(-1) ?? null, today: localDate(now) };
}

/**
 * Makes the coming days' slots from the weekly templates (the daily job).
 * Safe to run again: slots made before are kept as they are.
 */
export async function generateDeliverySlots(
  _input: Record<string, never>,
  context: { now?: Date } = {},
): Promise<{ created: number }> {
  return generateSlots(getDb(), { now: context.now ?? new Date(), days: SLOT_DAYS_AHEAD });
}
