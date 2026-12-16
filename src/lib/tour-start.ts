/**
 * Whether a page should open the tour, and how. Its own file because the tour
 * loader, on every page, needs only this (DESIGN.md §8); src/lib/tour.ts has the rest.
 */

export const TOUR_STORAGE_KEY = 'alizon.tour.v1';

export type TourStart = 'start' | 'welcome' | 'resume' | 'cart-offer';

/** `state`: the saved tour (src/lib/tour.ts), read loosely: anything unexpected opens nothing. */
export function tourStart({
  search,
  pathname,
  state,
}: {
  search: string;
  pathname: string;
  state: { status?: unknown; cartOffered?: unknown } | null;
}): TourStart | null {
  const params = new URLSearchParams(search);
  if (params.has('tour')) return 'start';
  if (params.has('welcome')) return 'welcome';
  if (state?.status === 'running' || state?.status === 'paused') return 'resume';
  if (/^\/[a-z]{2}\/cart$/.test(pathname) && state?.cartOffered !== true && state?.status !== 'done') return 'cart-offer';
  return null;
}
