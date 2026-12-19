import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '@/db/admin-accounts';
import { applyMigrations } from '@/db/apply-migrations';
import { closeDb, getDb } from '@/db/client';
import {
  adminSessions,
  adminUsers,
  auditLog,
  deliverySlots,
  deliverySlotTemplates,
  deliverySlotZones,
  deliveryZones,
  deliveryZoneTranslations,
  orders,
  rateLimits,
} from '@/db/schema';
import { addDays, isoWeekday, localDate } from '@/lib/addis-time';
import {
  createDeliveryFixtures,
  createOrderFixtures,
  createSlot,
  FIXTURE_PREFIX,
  type Fixtures,
  later,
  randomPhone,
  removeDeliveryFixtures,
  removeOrderFixtures,
  type ZoneName,
} from '@/test/order-fixtures';
import { getCart } from '../cart';
import { cartSnapshot, placeOrder } from '../checkout';
import { listDeliveryZones } from '../delivery';
import { listAuditEntries } from './audit-log';
import { createSession } from './auth';
import { getDashboard } from './dashboard';
import {
  deleteSlotTemplate,
  listAdminSlots,
  listAdminZones,
  listSlotTemplates,
  makeSlotsNow,
  saveSlot,
  saveSlotTemplate,
  saveZone,
  type ZoneInput,
} from './delivery';

// Delivery areas, times, the weekly template, the audit log and the dashboard
// against the Neon "test" branch only (see catalog.db.test.ts), on fixture
// areas whose slugs start with FIXTURE_PREFIX. Skipped without it.
const testDatabaseUrl = process.env.DATABASE_URL ?? '';

let ids: Fixtures;
let zones: Record<ZoneName, number>;
let owner: { id: number; session: string };
let staff: { id: number; session: string };
const adminIds: number[] = [];
const anonymous = { session: undefined };

async function createAdmin(role: 'owner' | 'staff') {
  const [user] = await getDb()
    .insert(adminUsers)
    .values({
      email: `delivery-${role}-${randomUUID()}@example.com`,
      name: `Delivery ${role}`,
      passwordHash: await hashPassword('not used in these tests'),
      role,
    })
    .returning({ id: adminUsers.id });
  adminIds.push(user.id);
  return { id: user.id, session: await createSession(user.id, new Date()) };
}

/** Places a real order (checkout) in area A for the delivery time `slotId`. */
async function placeTestOrder(slotId: number) {
  const cart = [{ productId: ids.uncounted, quantity: 1 }];
  const seen = cartSnapshot(await getCart({}, { cart, locale: 'en', zoneId: zones.a }));
  const result = await placeOrder(
    {
      checkoutKey: randomUUID(),
      name: 'Almaz Tesfaye',
      phone: randomPhone(),
      address: 'Kebele 05, near the market',
      landmark: 'Green door',
      notes: '',
      zoneId: zones.a,
      slotId,
      paymentMethod: 'bank_transfer',
      seen,
    },
    { cart, locale: 'en', clientKey: randomUUID() },
  );
  if (result.status !== 'created') throw new Error(`Expected an order, got ${JSON.stringify(result)}`);
  return result.orderNumber;
}

const zoneInput = (overrides: Partial<ZoneInput> = {}): ZoneInput => ({
  slug: '',
  nameEn: 'Test area D',
  nameAm: 'የሙከራ አካባቢ አራት',
  nameOm: '',
  neighborhoodsEn: 'Test Kebele Four,  Bore',
  neighborhoodsAm: '',
  neighborhoodsOm: '',
  fee: '45.50',
  minimumOrder: '300',
  freeDelivery: '',
  aliases: 'Testaria',
  notes: 'Blue gate.',
  sortOrder: '9100',
  isActive: true,
  reviewedAm: false,
  reviewedOm: false,
  ...overrides,
});

async function auditFor(entityType: string, entityId: number | string) {
  return getDb()
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.entityType, entityType), eq(auditLog.entityId, String(entityId))))
    .orderBy(auditLog.id);
}

describe.skipIf(!testDatabaseUrl)('delivery, audit log and dashboard in the admin (test database)', { timeout: 120_000 }, () => {
  beforeAll(async () => {
    vi.stubEnv('APP_SECRET', 'test-only-secret-for-vitest-0123456789abcdef');
    vi.stubEnv('RATE_LIMIT_MULTIPLIER', '1000');
    vi.stubEnv('ORDER_PAYMENT_WINDOW_MINUTES', '');
    await applyMigrations(testDatabaseUrl);
    ids = await createOrderFixtures(getDb());
    zones = await createDeliveryFixtures(getDb());
    owner = await createAdmin('owner');
    staff = await createAdmin('staff');
  }, 180_000);

  afterAll(async () => {
    const db = getDb();
    await removeOrderFixtures(db);
    await removeDeliveryFixtures(db);
    // Entries these tests' admins wrote about areas, times and weekly times.
    await db.delete(auditLog).where(inArray(auditLog.actorId, adminIds.map(String)));
    await db.delete(adminSessions).where(inArray(adminSessions.adminId, adminIds));
    await db.delete(adminUsers).where(inArray(adminUsers.id, adminIds));
    await db.delete(rateLimits);
    await closeDb();
    vi.unstubAllEnvs();
  });

  it('refuses everything without a session, and the owner-only work for staff', async () => {
    const slotInput = { capacity: '1', cutoffMinutes: '0', isActive: true, zoneIds: [String(zones.a)] };
    const templateInput = { weekday: '1', startTime: '05:00', endTime: '06:00', ...slotInput };
    for (const context of [anonymous, { session: staff.session }]) {
      const problem = context === anonymous ? 'unauthenticated' : 'forbidden';
      await expect(listAdminZones({}, context)).rejects.toMatchObject({ problem });
      await expect(saveZone(zoneInput(), context)).rejects.toMatchObject({ problem });
      await expect(listAdminSlots({}, { ...context, locale: 'en' })).rejects.toMatchObject({ problem });
      await expect(saveSlot(slotInput, context)).rejects.toMatchObject({ problem });
      await expect(listSlotTemplates({}, { ...context, locale: 'en' })).rejects.toMatchObject({ problem });
      await expect(saveSlotTemplate(templateInput, context)).rejects.toMatchObject({ problem });
      await expect(deleteSlotTemplate({ id: 1 }, context)).rejects.toMatchObject({ problem });
      await expect(makeSlotsNow({}, context)).rejects.toMatchObject({ problem });
      await expect(listAuditEntries({}, context)).rejects.toMatchObject({ problem });
    }
    await expect(getDashboard({}, anonymous)).rejects.toMatchObject({ problem: 'unauthenticated' });
    // Staff see the dashboard.
    await expect(getDashboard({}, { session: staff.session })).resolves.toMatchObject({ today: localDate(new Date()) });
  });

  describe('areas', () => {
    it('adds one in santim with its search text and translations, and audits it', async () => {
      const result = await saveZone(zoneInput({ slug: `${FIXTURE_PREFIX}zone-d` }), { session: owner.session });
      expect(result).toMatchObject({ status: 'saved' });
      if (result.status !== 'saved') return;
      const [zone] = await getDb().select().from(deliveryZones).where(eq(deliveryZones.id, result.id));
      expect(zone).toMatchObject({ feeSantim: 4550, minimumOrderSantim: 30000, notes: 'Blue gate.', isActive: true });
      expect(zone.searchText).toContain('test kebele four bore');
      expect(zone.searchText).toContain('testaria');
      const texts = await getDb().select().from(deliveryZoneTranslations).where(eq(deliveryZoneTranslations.zoneId, result.id));
      expect(texts.map((text) => [text.locale, text.needsReview]).sort()).toEqual([
        ['am', true],
        ['en', false],
      ]);
      // The checkout offers it at once, with a neighborhood typed any way.
      const shown = await listDeliveryZones({}, { locale: 'en' });
      expect(shown.find((option) => option.id === result.id)).toMatchObject({ feeSantim: 4550, name: 'Test area D' });
      const [entry] = await auditFor('delivery_zone', result.id);
      expect(entry).toMatchObject({ action: 'delivery_zone.created', actorId: String(owner.id), before: null });
      expect(entry.after).toMatchObject({ feeSantim: 4550, minimumOrderSantim: 30000 });
    });

    it('refuses a taken web name and bad amounts, then changes and hides one with before and after', async () => {
      const taken = await saveZone(zoneInput({ slug: `${FIXTURE_PREFIX}zone-a` }), { session: owner.session });
      expect(taken).toEqual({ status: 'invalid', fieldErrors: { slug: 'slug_taken' } });
      const bad = await saveZone(zoneInput({ fee: '-1', minimumOrder: '', nameEn: '' }), { session: owner.session });
      expect(bad).toMatchObject({ status: 'invalid', fieldErrors: { fee: 'amount_invalid', minimumOrder: 'required', nameEn: 'required' } });

      const id = zones.b;
      const changed = await saveZone(
        zoneInput({
          id: String(id),
          slug: `${FIXTURE_PREFIX}zone-b`,
          nameEn: 'Test area B',
          fee: '90',
          freeDelivery: '1000',
          isActive: false,
        }),
        { session: owner.session },
      );
      expect(changed).toEqual({ status: 'saved', id });
      const [entry] = (await auditFor('delivery_zone', id)).slice(-1);
      expect(entry.before).toMatchObject({ feeSantim: 8000, freeDeliveryOverSantim: null, isActive: true });
      expect(entry.after).toMatchObject({ feeSantim: 9000, freeDeliveryOverSantim: 100000, isActive: false });
      expect((await listDeliveryZones({}, { locale: 'en' })).some((zone) => zone.id === id)).toBe(false);
      expect((await listAdminZones({}, { session: owner.session })).find((zone) => zone.id === id)).toMatchObject({
        isActive: false,
        feeSantim: 9000,
      });
    });
  });

  describe('delivery times', () => {
    it('adds a time by hand for the chosen areas, refusing past times and no areas', async () => {
      const owned = { session: owner.session };
      const tomorrow = addDays(localDate(new Date()), 1);
      const input = {
        date: tomorrow,
        startTime: '05:07',
        endTime: '06:13',
        capacity: '3',
        cutoffMinutes: '30',
        isActive: true,
        zoneIds: [String(zones.a)],
      };
      expect(await saveSlot({ ...input, date: addDays(tomorrow, -2) }, owned)).toEqual({
        status: 'invalid',
        fieldErrors: { date: 'in_past' },
      });
      expect(await saveSlot({ ...input, date: localDate(new Date()), startTime: '00:00' }, owned)).toEqual({
        status: 'invalid',
        fieldErrors: { startTime: 'in_past' },
      });
      expect(await saveSlot({ ...input, zoneIds: [] }, owned)).toEqual({
        status: 'invalid',
        fieldErrors: { zones: 'zones_missing' },
      });
      expect(await saveSlot({ ...input, zoneIds: ['999999999'] }, owned)).toEqual({
        status: 'invalid',
        fieldErrors: { zones: 'zones_missing' },
      });
      const created = await saveSlot(input, owned);
      expect(created).toMatchObject({ status: 'saved' });
      if (created.status !== 'saved') return;
      const day = await listAdminSlots({ date: tomorrow }, { ...owned, locale: 'en' });
      expect(day.slots.find((slot) => slot.id === created.id)).toMatchObject({
        startMinute: 307,
        endMinute: 373,
        capacity: 3,
        cutoffMinutes: 30,
        zoneIds: [zones.a],
        fromTemplate: false,
        placesTaken: 0,
      });
      expect(await auditFor('delivery_slot', created.id)).toEqual([
        expect.objectContaining({ action: 'delivery_slot.created', actorId: String(owner.id) }),
      ]);
    });

    it('lowers capacity below the places taken without cancelling orders, and leaves ended times alone', async () => {
      const owned = { session: owner.session };
      const slotId = await createSlot(getDb(), { startsAt: later({ days: 3 }), capacity: 2, zoneIds: [zones.a] });
      const number = await placeTestOrder(slotId);
      const saved = await saveSlot(
        { id: String(slotId), capacity: '0', cutoffMinutes: '60', isActive: true, zoneIds: [String(zones.a), String(zones.b)] },
        owned,
      );
      expect(saved).toEqual({ status: 'saved', id: slotId });
      const [order] = await getDb().select({ status: orders.status }).from(orders).where(eq(orders.number, number));
      expect(order.status).toBe('pending_payment');
      const day = await listAdminSlots({ date: localDate(later({ days: 3 })) }, { ...owned, locale: 'en' });
      expect(day.slots.find((slot) => slot.id === slotId)).toMatchObject({
        capacity: 0,
        cutoffMinutes: 60,
        placesTaken: 1,
        zoneIds: [zones.a, zones.b].sort((a, b) => a - b),
      });
      const [entry] = (await auditFor('delivery_slot', slotId)).slice(-1);
      expect(entry).toMatchObject({
        action: 'delivery_slot.updated',
        before: { capacity: 2, cutoffMinutes: 120, zoneIds: [zones.a] },
        after: { capacity: 0, cutoffMinutes: 60 },
      });

      const ended = await createSlot(getDb(), { startsAt: later({ days: -1 }), zoneIds: [zones.a] });
      expect(
        await saveSlot({ id: String(ended), capacity: '5', cutoffMinutes: '0', isActive: true, zoneIds: [String(zones.a)] }, owned),
      ).toEqual({ status: 'not_allowed' });
    });
  });

  describe('weekly times', () => {
    it('adds one, refuses the same clock times twice, makes its times once, and deletion keeps them', async () => {
      const owned = { session: owner.session };
      const day = addDays(localDate(new Date()), 2);
      const input = {
        weekday: String(isoWeekday(day)),
        startTime: '04:11',
        endTime: '04:59',
        capacity: '4',
        cutoffMinutes: '15',
        isActive: true,
        zoneIds: [String(zones.a)],
      };
      expect(await saveSlotTemplate({ ...input, capacity: '0' }, owned)).toMatchObject({
        status: 'invalid',
        fieldErrors: { capacity: 'number_invalid' },
      });
      const created = await saveSlotTemplate(input, owned);
      expect(created).toMatchObject({ status: 'saved' });
      if (created.status !== 'saved') return;
      expect(await saveSlotTemplate(input, owned)).toEqual({ status: 'invalid', fieldErrors: { startTime: 'time_taken' } });

      const first = await makeSlotsNow({}, owned);
      expect(first.created).toBeGreaterThanOrEqual(1);
      const made = await getDb().select().from(deliverySlots).where(eq(deliverySlots.templateId, created.id));
      expect(made.length).toBeGreaterThanOrEqual(1);
      expect(made.every((slot) => slot.capacity === 4 && slot.cutoffMinutes === 15)).toBe(true);
      const links = await getDb()
        .select()
        .from(deliverySlotZones)
        .where(
          inArray(
            deliverySlotZones.slotId,
            made.map((slot) => slot.id),
          ),
        );
      expect(links.every((link) => link.zoneId === zones.a)).toBe(true);
      expect(await makeSlotsNow({}, owned)).toEqual({ created: 0 });
      const generated = await getDb()
        .select()
        .from(auditLog)
        .where(and(eq(auditLog.action, 'delivery_slots.generated'), eq(auditLog.actorId, String(owner.id))));
      expect(generated.map((entry) => entry.after)).toEqual([{ created: first.created }, { created: 0 }]);

      // Changing it doesn't change times already made.
      expect(await saveSlotTemplate({ ...input, id: String(created.id), capacity: '9' }, owned)).toEqual({
        status: 'saved',
        id: created.id,
      });
      const [still] = await getDb().select().from(deliverySlots).where(eq(deliverySlots.id, made[0].id));
      expect(still.capacity).toBe(4);

      expect(await deleteSlotTemplate({ id: created.id }, owned)).toEqual({ status: 'done' });
      expect(await getDb().select().from(deliverySlotTemplates).where(eq(deliverySlotTemplates.id, created.id))).toEqual([]);
      const kept = await getDb()
        .select()
        .from(deliverySlots)
        .where(
          inArray(
            deliverySlots.id,
            made.map((slot) => slot.id),
          ),
        );
      expect(kept.map((slot) => slot.templateId)).toEqual(made.map(() => null));
      expect((await auditFor('delivery_template', created.id)).map((entry) => entry.action)).toEqual([
        'delivery_template.created',
        'delivery_template.updated',
        'delivery_template.deleted',
      ]);
    });
  });

  it('shows the audit log newest first, by kind and by admin', async () => {
    const owned = { session: owner.session };
    const byOwner = await listAuditEntries({ admin: String(owner.id), type: 'delivery_zone' }, owned);
    expect(byOwner.total).toBeGreaterThanOrEqual(2);
    expect(byOwner.entries.every((entry) => entry.entityType === 'delivery_zone' && entry.actorName === 'Delivery owner')).toBe(true);
    const times = byOwner.entries.map((entry) => entry.occurredAt.getTime());
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    // An unknown kind or admin shows everything rather than nothing.
    const unknown = await listAuditEntries({ type: 'no-such-type', admin: 'x', day: 'yesterday' }, owned);
    expect(unknown.filter).toEqual({ type: '', admin: null, day: null });
    const byStaff = await listAuditEntries({ admin: String(staff.id) }, owned);
    expect(byStaff.total).toBe(0);
  });

  it('counts the dashboard: today’s orders, waiting payments and delivery times 80% full or more', async () => {
    const busy = await createSlot(getDb(), { startsAt: later({ days: 1 }), capacity: 1, zoneIds: [zones.a] });
    const quiet = await createSlot(getDb(), { startsAt: later({ days: 1, minutes: 180 }), capacity: 10, zoneIds: [zones.a] });
    await placeTestOrder(busy);
    await placeTestOrder(quiet);
    const board = await getDashboard({}, { session: staff.session });
    expect(board.ordersToday).toBeGreaterThanOrEqual(2);
    expect(board.waitingPayment).toBeGreaterThanOrEqual(2);
    expect(board.oldestWaiting).toBeInstanceOf(Date);
    expect(board.busySlots.find((slot) => slot.id === busy)).toMatchObject({ capacity: 1, placesTaken: 1 });
    expect(board.busySlots.some((slot) => slot.id === quiet)).toBe(false);
  });
});
