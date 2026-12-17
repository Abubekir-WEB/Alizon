import 'server-only';
import { desc, gt, gte, type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { searchTermCounts } from '@/db/schema';
import { addDays, localDate } from '@/lib/addis-time';
import { type AdminContext, authorize } from './auth';

export type SearchTermRow = { term: string; searches: number; zeroResults: number };
export type SearchReport = { days: 7 | 30; top: SearchTermRow[]; notFound: SearchTermRow[] };

const ROWS = 50;
const inputSchema = z.object({ days: z.enum(['7', '30']).catch('7') });

/** What shoppers searched for in the last 7 or 30 days (all languages): most searched, and searched but not found. */
export async function getSearchReport(input: unknown, context: AdminContext): Promise<SearchReport> {
  await authorize(context, 'catalog.manage');
  const days = Number(inputSchema.parse(input ?? {}).days) as 7 | 30;
  const since = addDays(localDate(context.now ?? new Date()), -(days - 1));
  const searches = sql<number>`sum(${searchTermCounts.searches})`.mapWith(Number);
  const zeroResults = sql<number>`sum(${searchTermCounts.zeroResults})`.mapWith(Number);
  const rows = (having?: SQL) =>
    getDb()
      .select({ term: searchTermCounts.term, searches, zeroResults })
      .from(searchTermCounts)
      .where(gte(searchTermCounts.day, since))
      .groupBy(searchTermCounts.term)
      .having(having)
      .orderBy(desc(having ? zeroResults : searches), searchTermCounts.term)
      .limit(ROWS);
  const [top, notFound] = await Promise.all([rows(), rows(gt(zeroResults, 0))]);
  return { days, top, notFound };
}
