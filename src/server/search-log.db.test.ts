import { randomUUID } from 'node:crypto';
import { like } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { applyMigrations } from '@/db/apply-migrations';
import { closeDb, getDb } from '@/db/client';
import { searchTermCounts } from '@/db/schema';
import { normalizeForSearch } from '@/lib/search-normalize';
import { getSearchReport } from './admin/searches';
import { recordSearch, searchTermToLog } from './search-log';

// The admin's role check itself is tested in admin/permissions.test.ts and
// auth.test.ts; here only which permission the report asks for.
const asked: string[] = [];
vi.mock('./admin/auth', () => ({ authorize: async (_context: unknown, permission: string) => void asked.push(permission) }));

describe('searchTermToLog: nothing personal is counted', () => {
  it('keeps product words, normalized', () => {
    expect(searchTermToLog('  Red TEFF ')).toBe('red tef');
    expect(searchTermToLog('ጤፍ 5kg')).toBe('ጤፍ 5kg');
  });

  it('drops phones, order numbers, emails, long numbers and long text', () => {
    for (const query of ['0911234567', '+251 91 123 4567', '7KQ4-M2XP', 'me@example.com', '123456', '12-34-56', 'a'.repeat(41), '', '%', 'x']) {
      expect(searchTermToLog(query), query).toBeNull();
    }
  });
});

const testDatabaseUrl = process.env.DATABASE_URL ?? '';

describe.skipIf(!testDatabaseUrl)('search counts (test database)', { timeout: 60_000 }, () => {
  // Letters only, already normalized (no doubled letters): a term of its own.
  const prefix = normalizeForSearch(`zt${randomUUID().slice(0, 8).replace(/\d/g, 'q')}`);
  const day = new Date('2026-12-10T09:00:00Z');

  beforeAll(async () => {
    await applyMigrations(testDatabaseUrl);
  }, 120_000);

  afterAll(async () => {
    await getDb().delete(searchTermCounts).where(like(searchTermCounts.term, `${prefix}%`));
    await closeDb();
  });

  it('counts searches and searches that found nothing, per day, language and term', async () => {
    await recordSearch({ query: `${prefix}a`, found: 3, locale: 'en' }, day);
    await recordSearch({ query: `${prefix.toUpperCase()}A`, found: 0, locale: 'en' }, day);
    await recordSearch({ query: `${prefix}a`, found: 0, locale: 'am' }, day);
    await recordSearch({ query: `${prefix}b 0911234567`, found: 0, locale: 'en' }, day); // personal: not stored
    const rows = await getDb().select().from(searchTermCounts).where(like(searchTermCounts.term, `${prefix}%`));
    expect(rows.map(({ locale, term, searches, zeroResults }) => ({ locale, term, searches, zeroResults })).sort((a, b) => a.locale.localeCompare(b.locale))).toEqual([
      { locale: 'am', term: `${prefix}a`, searches: 1, zeroResults: 1 },
      { locale: 'en', term: `${prefix}a`, searches: 2, zeroResults: 1 },
    ]);
  });

  it('reports the last 7 or 30 days to the owner, all languages together', async () => {
    await recordSearch({ query: `${prefix}old`, found: 0, locale: 'en' }, new Date('2026-11-20T09:00:00Z'));
    const week = await getSearchReport({ days: '7' }, { session: undefined, now: day });
    expect(asked).toEqual(['catalog.manage']);
    expect(week.days).toBe(7);
    expect(week.top.find((row) => row.term === `${prefix}a`)).toEqual({ term: `${prefix}a`, searches: 3, zeroResults: 2 });
    expect(week.notFound.map((row) => row.term)).toContain(`${prefix}a`);
    expect(week.top.map((row) => row.term)).not.toContain(`${prefix}old`);
    const month = await getSearchReport({ days: '30' }, { session: undefined, now: day });
    expect(month.notFound.map((row) => row.term)).toContain(`${prefix}old`);
    expect((await getSearchReport({ days: "7' or 1=1" }, { session: undefined, now: day })).days).toBe(7);
  });
});
