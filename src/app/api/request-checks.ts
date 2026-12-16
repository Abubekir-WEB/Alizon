// Checks shared by the JSON routes the shop's own pages call (/api/cart, /api/assistant, /api/voice/*).

/**
 * Only this site's own pages may call these routes. Browsers send
 * Sec-Fetch-Site; older ones send Origin with every POST. A request with
 * neither comes from an old browser or a program, not from another site's
 * page: requiring a JSON body already means such a page would need a CORS
 * preflight, which these routes never allow (the recording upload, a form
 * body, relies on the first two checks). Same rule as Next.js uses for
 * Server Actions (x-forwarded-host first, then host).
 */
export function fromThisSite(request: Request): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin';
  const origin = request.headers.get('origin');
  if (!origin) return true;
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function answer(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
}
