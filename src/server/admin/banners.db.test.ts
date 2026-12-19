import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '@/db/admin-accounts';
import { applyMigrations } from '@/db/apply-migrations';
import { closeDb, getDb } from '@/db/client';
import { adminSessions, adminUsers, auditLog, bannerTranslations, banners } from '@/db/schema';
import { addisDateTimeToUtc } from '@/lib/banners';
import { createOrderFixtures, type Fixtures, removeOrderFixtures } from '@/test/order-fixtures';
import { bannerForPlacement } from '../banners';
import { createSession } from './auth';
import type { ImageStorage } from '../images/storage';
import {
  approveBanner,
  archiveBanner,
  type BannerInput,
  copyBannerToNextYear,
  getAdminBanner,
  listBanners,
  listProductOptions,
  removeBannerPhoto,
  saveBanner,
  sendBackBanner,
  setBannerOverride,
  uploadBannerPhoto,
} from './banners';

// Seasonal banners against the Neon "test" branch only (see
// src/server/catalog.db.test.ts): drafts, approval, overrides, the audit log
// and the one banner a place shows. Banners are cleared first (the test
// branch holds no real ones). Skipped without the test database.
const testDatabaseUrl = process.env.DATABASE_URL ?? '';

let ids: Fixtures;
let owner: { id: number; session: string };
let staff: { id: number; session: string };
const adminIds: number[] = [];

async function createAdmin(role: 'owner' | 'staff') {
  const [user] = await getDb()
    .insert(adminUsers)
    .values({
      email: `banners-${role}-${randomUUID()}@example.com`,
      name: `Banners ${role}`,
      passwordHash: await hashPassword('not used in these tests'),
      role,
    })
    .returning({ id: adminUsers.id });
  adminIds.push(user.id);
  return { id: user.id, session: await createSession(user.id, new Date()) };
}

const empty = { title: '', subtitle: '', button: '', alt: '' };

function input(overrides: Partial<BannerInput> = {}): BannerInput {
  return {
    occasion: 'enkutatash',
    placement: 'home_hero',
    theme: 'teff',
    priority: '10',
    startsAt: '2026-09-11T00:00',
    endsAt: '2026-09-18T00:00',
    linkKind: 'collection',
    linkQuery: '/products?sort=best&local=1',
    text: {
      en: { title: 'Fresh for the new year', subtitle: 'Vegetables and spices for the holiday', button: 'See groceries', alt: '' },
      am: { title: 'ለአዲስ ዓመት ትኩስ', subtitle: '', button: 'ግሮሰሪ ይመልከቱ', alt: '' },
      om: empty,
    },
    ...overrides,
  };
}

async function create(overrides: Partial<BannerInput> = {}, who = staff) {
  const result = await saveBanner(input(overrides), { session: who.session });
  if (result.status !== 'saved') throw new Error(`Expected a banner, got ${JSON.stringify(result)}`);
  return result.id;
}

async function row(id: number) {
  const [found] = await getDb().select().from(banners).where(eq(banners.id, id));
  return found;
}

async function auditOf(id: number) {
  return getDb()
    .select({ action: auditLog.action, actorId: auditLog.actorId, before: auditLog.before, after: auditLog.after })
    .from(auditLog)
    .where(and(eq(auditLog.entityType, 'banner'), eq(auditLog.entityId, String(id))))
    .orderBy(asc(auditLog.id));
}

/** During the test banners' dates. */
const during = addisDateTimeToUtc('2026-09-12T10:00')!;

describe.skipIf(!testDatabaseUrl)('seasonal banners (test database)', { timeout: 120_000 }, () => {
  beforeAll(async () => {
    await applyMigrations(testDatabaseUrl);
    ids = await createOrderFixtures(getDb());
    await getDb().delete(banners);
    owner = await createAdmin('owner');
    staff = await createAdmin('staff');
  }, 180_000);

  afterAll(async () => {
    const db = getDb();
    await db.delete(banners);
    await removeOrderFixtures(db);
    await db.delete(adminSessions).where(inArray(adminSessions.adminId, adminIds));
    await db.delete(auditLog).where(inArray(auditLog.actorId, adminIds.map(String)));
    await db.delete(adminUsers).where(inArray(adminUsers.id, adminIds));
    await closeDb();
  });

  it('lets staff draft a banner, stored in UTC from Addis Ababa time, and audits it', async () => {
    const id = await create();
    const saved = await row(id);
    expect(saved).toMatchObject({ status: 'draft', createdBy: staff.id, approvedBy: null, linkQuery: 'sort=best&local=1' });
    expect(saved.startsAt.toISOString()).toBe('2026-09-10T21:00:00.000Z');
    const texts = await getDb().select().from(bannerTranslations).where(eq(bannerTranslations.bannerId, id));
    expect(Object.fromEntries(texts.map((t) => [t.locale, t.needsReview]))).toEqual({ en: false, am: true });
    expect(await auditOf(id)).toMatchObject([{ action: 'banner.created', actorId: String(staff.id), before: null }]);
  });

  it('refuses what staff may not do: approve, send back, force on or off', async () => {
    const id = await create();
    const context = { session: staff.session };
    await expect(approveBanner({ id }, context)).rejects.toMatchObject({ problem: 'forbidden' });
    await expect(sendBackBanner({ id, note: 'no' }, context)).rejects.toMatchObject({ problem: 'forbidden' });
    await expect(setBannerOverride({ id, override: 'force_on' }, context)).rejects.toMatchObject({ problem: 'forbidden' });
    await expect(saveBanner(input(), { session: undefined })).rejects.toMatchObject({ problem: 'unauthenticated' });
    expect((await row(id)).status).toBe('draft');
  });

  it('lets the owner approve, also their own banner, recorded in the audit log', async () => {
    const id = await create({}, owner);
    const now = new Date('2026-09-01T00:00:00Z');
    expect(await approveBanner({ id }, { session: owner.session, now })).toEqual({ status: 'done', shopPlace: 'home_hero' });
    expect(await row(id)).toMatchObject({ status: 'scheduled', approvedBy: owner.id, approvedAt: now });
    const audit = await auditOf(id);
    expect(audit.at(-1)).toMatchObject({ action: 'banner.approved', actorId: String(owner.id), before: { status: 'draft' }, after: { status: 'scheduled', approvedBy: owner.id } });
    // Approving twice, or a banner whose end has passed, is refused.
    expect(await approveBanner({ id }, { session: owner.session })).toEqual({ status: 'not_allowed' });
    const old = await create({ startsAt: '2020-01-01T00:00', endsAt: '2020-01-02T00:00' });
    expect(await approveBanner({ id: old }, { session: owner.session })).toEqual({ status: 'ended' });
  });

  it('makes an edited approved banner a draft again, off the shop until approved', async () => {
    const id = await create({ placement: 'cart' });
    await approveBanner({ id }, { session: owner.session, now: new Date('2026-09-01T00:00:00Z') });
    expect((await bannerForPlacement({ placement: 'cart' }, { now: during })).banner?.id).toBe(id);

    expect(await saveBanner({ ...input({ placement: 'cart' }), id: String(id) }, { session: staff.session })).toEqual({ status: 'saved', id, shopPlace: 'cart' });
    expect(await row(id)).toMatchObject({ status: 'draft', approvedBy: null, approvedAt: null, updatedBy: staff.id });
    expect((await bannerForPlacement({ placement: 'cart' }, { now: during })).banner).toBeNull();
    expect((await auditOf(id)).at(-1)).toMatchObject({ action: 'banner.updated', before: { status: 'scheduled' }, after: { status: 'draft' } });
  });

  it('sends a banner back with a note, and archives one for good', async () => {
    const id = await create();
    // A draft: the shop doesn't change, so no page is refreshed.
    expect(await sendBackBanner({ id, note: '  Check the Oromo title  ' }, { session: owner.session })).toEqual({ status: 'done', shopPlace: null });
    expect((await row(id)).reviewNote).toBe('Check the Oromo title');
    expect(await archiveBanner({ id }, { session: staff.session })).toEqual({ status: 'done', shopPlace: null });
    expect((await row(id)).status).toBe('archived');
    expect(await saveBanner({ ...input(), id: String(id) }, { session: staff.session })).toEqual({ status: 'not_allowed' });
    expect(await approveBanner({ id }, { session: owner.session })).toEqual({ status: 'not_allowed' });
    expect((await auditOf(id)).map((entry) => entry.action)).toEqual(['banner.created', 'banner.sent_back', 'banner.archived']);
  });

  it('shows one banner per place: the forced one, then the highest priority', async () => {
    const approve = async (overrides: Partial<BannerInput>) => {
      const id = await create({ placement: 'checkout_side', ...overrides });
      await approveBanner({ id }, { session: owner.session, now: new Date('2026-09-01T00:00:00Z') });
      return id;
    };
    const low = await approve({ priority: '5' });
    const high = await approve({ priority: '60' });
    await create({ placement: 'checkout_side', priority: '100' }); // a draft: never shown
    const place = { placement: 'checkout_side' as const };

    expect((await bannerForPlacement(place, { now: during })).banner?.id).toBe(high);
    expect(await setBannerOverride({ id: high, override: 'force_off' }, { session: owner.session })).toEqual({ status: 'done', shopPlace: 'checkout_side' });
    expect((await bannerForPlacement(place, { now: during })).banner?.id).toBe(low);
    // Forced on: shown before its start, ahead of everything else.
    await setBannerOverride({ id: high, override: 'force_on' }, { session: owner.session });
    const early = addisDateTimeToUtc('2026-08-01T10:00')!;
    expect((await bannerForPlacement(place, { now: early })).banner?.id).toBe(high);
    expect((await auditOf(high)).at(-1)).toMatchObject({ action: 'banner.override', before: { override: 'force_off' }, after: { override: 'force_on' } });
    await setBannerOverride({ id: high, override: 'none' }, { session: owner.session });

    // The cached copy expires at the next start or end, on the Addis Ababa clock.
    expect((await bannerForPlacement(place, { now: early })).nextChangeAt).toEqual(addisDateTimeToUtc('2026-09-11T00:00'));
    // At the end time it hides.
    expect((await bannerForPlacement(place, { now: addisDateTimeToUtc('2026-09-18T00:00')! })).banner).toBeNull();
  });

  it('reads the link and the texts for the shop, without a hidden product', async () => {
    const approve = async (overrides: Partial<BannerInput>) => {
      const id = await create({ placement: 'category_top', ...overrides });
      await approveBanner({ id }, { session: owner.session, now: new Date('2026-09-01T00:00:00Z') });
      return id;
    };
    const place = { placement: 'category_top' as const };
    const hidden = await approve({ priority: '90', linkKind: 'product', linkId: String(ids.retired) });
    const shown = await bannerForPlacement(place, { now: during });
    expect(shown.banner).toMatchObject({ id: hidden, href: null });
    expect(Object.keys(shown.banner?.texts ?? {}).sort()).toEqual(['am', 'en']);

    await setBannerOverride({ id: hidden, override: 'force_off' }, { session: owner.session });
    const category = await approve({ priority: '80', linkKind: 'category', linkId: String(ids.categoryId) });
    const result = await bannerForPlacement(place, { now: during });
    expect(result.banner?.id).toBe(category);
    expect(result.banner?.href).toMatch(/^\/categories\/m2-test-/);
  });

  it('refuses a banner with missing or wrong fields, naming each one', async () => {
    const result = await saveBanner(
      input({
        occasion: 'christmas',
        priority: '101',
        startsAt: '2026-09-11T00:00',
        endsAt: '2026-09-10T00:00',
        linkQuery: '/cart',
        text: { en: { ...empty, subtitle: 'x' }, am: { title: 'ለአዲስ ዓመት', subtitle: '', button: '', alt: '' }, om: empty },
      }),
      { session: staff.session },
    );
    expect(result).toEqual({
      status: 'invalid',
      fieldErrors: { occasion: 'required', priority: 'number_invalid', endsAt: 'end_not_after_start', link: 'link_invalid', titleEn: 'required', buttonAm: 'button_required' },
    });
    const missing = await saveBanner(input({ linkKind: 'product', linkId: '2147483000' }), { session: staff.session });
    expect(missing).toEqual({ status: 'invalid', fieldErrors: { link: 'link_missing' } });
  });

  it('copies a fixed holiday to the same Ethiopian day next year, as a draft, and audits it', async () => {
    const id = await create({ deliverBy: '2026-09-10' });
    await approveBanner({ id }, { session: owner.session, now: new Date('2026-09-01T00:00:00Z') });
    const result = await copyBannerToNextYear({ id }, { session: staff.session });
    if (result.status !== 'done') throw new Error(JSON.stringify(result));
    const copy = await row(result.id);
    // Meskerem 1 2019 (11 Sept 2026) → Meskerem 1 2020 (12 Sept 2027); Pagume 5 → Pagume 5.
    expect(copy).toMatchObject({ status: 'draft', approvedBy: null, createdBy: staff.id, occasion: 'enkutatash', deliverBy: '2027-09-10' });
    expect(copy.startsAt).toEqual(addisDateTimeToUtc('2027-09-12T00:00'));
    expect(copy.endsAt).toEqual(addisDateTimeToUtc('2027-09-19T00:00'));
    expect((await row(id)).status).toBe('scheduled');
    expect((await auditOf(result.id)).at(-1)).toMatchObject({ action: 'banner.copied', actorId: String(staff.id), before: { copiedFrom: id } });

    const page = await getAdminBanner({ id: result.id }, { session: staff.session });
    expect(page).toMatchObject({ displayStatus: 'draft', createdByName: 'Banners staff', linkHref: '/products?sort=best&local=1' });
    expect(page?.texts.en?.title).toBe('Fresh for the new year');
    expect(page?.texts.am).toMatchObject({ title: 'ለአዲስ ዓመት ትኩስ', needsReview: true });

    // Moon-sighted holidays never get a suggested date.
    const eid = await create({ occasion: 'eid_al_fitr' });
    expect(await copyBannerToNextYear({ id: eid }, { session: staff.session })).toEqual({ status: 'not_allowed' });
    expect(await getAdminBanner({ id: '2147483000' }, { session: staff.session })).toBeNull();
  });

  it('lists banners with the approved banner that hides one of them, and when', async () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const approve = async (overrides: Partial<BannerInput>) => {
      const id = await create({ placement: 'home_hero', occasion: 'genna', ...overrides });
      await approveBanner({ id }, { session: owner.session, now });
      return id;
    };
    const low = await approve({ priority: '10', startsAt: '2027-01-01T00:00', endsAt: '2027-01-10T00:00' });
    const high = await approve({ priority: '50', startsAt: '2027-01-05T00:00', endsAt: '2027-01-08T00:00' });
    const list = await listBanners({}, { session: staff.session, locale: 'am', now });
    expect(list.find((b) => b.id === low)).toMatchObject({
      status: 'scheduled',
      title: 'ለአዲስ ዓመት ትኩስ',
      needsReview: true,
      hiddenBy: [{ id: high, from: addisDateTimeToUtc('2027-01-05T00:00'), to: addisDateTimeToUtc('2027-01-08T00:00') }],
    });
    expect(list.find((b) => b.id === high)?.hiddenBy).toEqual([]);

    await archiveBanner({ id: low }, { session: staff.session });
    expect((await listBanners({}, { session: staff.session, locale: 'en', now })).some((b) => b.id === low)).toBe(false);
    expect((await listBanners({ archived: true }, { session: staff.session, locale: 'en', now })).map((b) => b.id)).toContain(low);
  });

  it('adds and removes a picture, each time back to draft, audited', async () => {
    const id = await create({ placement: 'home_hero' });
    await approveBanner({ id }, { session: owner.session, now: new Date('2026-09-01T00:00:00Z') });
    const files = new Map<string, Uint8Array>();
    const storage: ImageStorage = {
      async put(key, body) {
        files.set(key, body);
      },
    };
    const photo = await sharp({ create: { width: 1600, height: 900, channels: 3, background: { r: 75, g: 46, b: 32 } } }).jpeg().toBuffer();
    expect(await uploadBannerPhoto({ bannerId: id, bytes: new Uint8Array(photo) }, { session: staff.session, storage })).toEqual({
      status: 'done',
      shopPlace: 'home_hero',
    });
    const withPhoto = await row(id);
    expect(withPhoto).toMatchObject({ status: 'draft', approvedBy: null });
    expect(withPhoto.imageKey).toMatch(/^banners\/[0-9a-f]{32}$/);
    expect([...files.keys()].sort()).toEqual([`${withPhoto.imageKey}-320.webp`, `${withPhoto.imageKey}-960.webp`]);
    expect(await uploadBannerPhoto({ bannerId: id, bytes: new Uint8Array([1, 2, 3]) }, { session: staff.session, storage })).toEqual({
      status: 'invalid',
      problem: 'image_type',
    });

    expect(await removeBannerPhoto({ bannerId: id }, { session: staff.session })).toEqual({ status: 'done', shopPlace: null });
    expect((await row(id)).imageKey).toBeNull();
    expect(await removeBannerPhoto({ bannerId: id }, { session: staff.session })).toEqual({ status: 'not_allowed' });
    expect((await auditOf(id)).map((entry) => entry.action)).toEqual(['banner.created', 'banner.approved', 'banner.photo', 'banner.photo_removed']);
  });

  it('offers products to link to, hidden ones marked, deleted ones left out', async () => {
    const options = await listProductOptions({}, { session: staff.session, locale: 'am' });
    expect(options.find((o) => o.id === ids.retired)).toEqual({ id: ids.retired, name: 'የሙከራ ሳሙና', isActive: false });
  });
});
