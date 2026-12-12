import { hasLocale } from 'next-intl';
import { adminContext, refusalPath } from '@/actions/admin/session';
import { routing } from '@/i18n/routing';
import { localDate } from '@/lib/addis-time';
import { AdminAuthError } from '@/server/admin/auth';
import { exportProductsCsv } from '@/server/admin/product-import';

// GET /api/admin/products-csv?locale=en: the catalog as a CSV file for the
// owner to edit in a spreadsheet and import again. Only reads; the session
// cookie (SameSite=Lax) and the owner role are checked.

export async function GET(request: Request): Promise<Response> {
  const asked = new URL(request.url).searchParams.get('locale') ?? '';
  const locale = hasLocale(routing.locales, asked) ? asked : routing.defaultLocale;
  try {
    const csv = await exportProductsCsv({}, await adminContext());
    return new Response(csv, {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="alizon-products-${localDate(new Date())}.csv"`,
        'cache-control': 'no-store',
        'x-robots-tag': 'noindex',
      },
    });
  } catch (error) {
    if (error instanceof AdminAuthError) {
      return new Response(null, { status: 303, headers: { location: `/${locale}${refusalPath(error)}` } });
    }
    throw error;
  }
}
