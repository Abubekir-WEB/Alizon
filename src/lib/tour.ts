/**
 * The guided ordering tour (DESIGN.md §10): targets, step format and the tour's
 * state, in one place so the voice assistant (Milestone 8) can reuse them. The
 * steps themselves are in content/tour.{am,om,en}.json. Plain functions only:
 * the always-loaded tour loader imports this file.
 */

/** Every `data-tour` value in the shop. Pages must keep these elements (never rename or remove). */
export const TOUR_TARGETS = [
  'search',
  'categories',
  'add-to-cart',
  'cart',
  'cart-page',
  'checkout-form',
  'delivery-zone',
  'delivery-fee',
  'delivery-slot',
  'contact',
  'address',
  'payment-options',
  'track-order',
  'order-number',
  'order-status',
  'filters',
  'delivery-promise',
] as const;
export type TourTarget = (typeof TOUR_TARGETS)[number];

/**
 * Where a step is shown: a path without the language ('/orders'), the first
 * matching link on the current page ({ follow }), or, when absent, the page of
 * the step before.
 */
export type TourRoute = string | { follow: string };
export type TourClip = { caption: string; audio: string; review?: string };
/** A step's sound is optional: a step recorded later shows its caption only (no Play button). */
export type TourStep = Omit<TourClip, 'audio'> & {
  audio?: string;
  id: string;
  order: number;
  route?: TourRoute;
  target: string;
  actionHint?: string;
};
export type TourContent = { locale: string; welcome: TourClip; steps: TourStep[]; finish: TourClip };

export { TOUR_STORAGE_KEY, type TourStart, tourStart } from './tour-start';

export type TourState = {
  status: 'off' | 'running' | 'paused' | 'done' | 'skipped';
  /** Index into the steps. */
  step: number;
  muted: boolean;
  /** The cart page offers the tour once. */
  cartOffered: boolean;
  /** The page each step was shown on, so Back returns there. */
  pages: Record<number, string>;
};

export const INITIAL_TOUR: TourState = { status: 'off', step: 0, muted: false, cartOffered: false, pages: {} };

export type TourAction =
  | { type: 'start' }
  | { type: 'next'; total: number }
  | { type: 'back' }
  | { type: 'visit'; step: number; path: string }
  | { type: 'skip' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'close' }
  | { type: 'mute'; muted: boolean }
  | { type: 'cartOffered' };

export function tourReducer(state: TourState, action: TourAction): TourState {
  switch (action.type) {
    case 'start':
      return { ...state, status: 'running', step: 0, pages: {} };
    case 'next':
      if (state.status !== 'running') return state;
      return state.step + 1 >= action.total ? { ...state, status: 'done' } : { ...state, step: state.step + 1 };
    case 'back':
      return state.status === 'running' ? { ...state, step: Math.max(0, state.step - 1) } : state;
    case 'visit':
      return { ...state, pages: { ...state.pages, [action.step]: action.path } };
    case 'skip':
      return { ...state, status: 'skipped' };
    case 'pause':
      return state.status === 'running' ? { ...state, status: 'paused' } : state;
    case 'resume':
      return state.status === 'paused' ? { ...state, status: 'running' } : state;
    case 'close':
      return state.status === 'done' ? { ...state, status: 'off' } : state;
    case 'mute':
      return { ...state, muted: action.muted };
    case 'cartOffered':
      return { ...state, cartOffered: true };
  }
}

/** The saved state; anything unreadable (old format, edited by hand) starts over. */
export function parseTourState(raw: string | null | undefined): TourState {
  try {
    const value = JSON.parse(raw ?? '');
    const statuses: TourState['status'][] = ['off', 'running', 'paused', 'done', 'skipped'];
    if (
      typeof value === 'object' &&
      value !== null &&
      statuses.includes(value.status) &&
      Number.isInteger(value.step) &&
      value.step >= 0 &&
      typeof value.muted === 'boolean' &&
      typeof value.cartOffered === 'boolean' &&
      typeof value.pages === 'object' &&
      value.pages !== null
    ) {
      return value;
    }
  } catch {
    // fall through
  }
  return INITIAL_TOUR;
}

/**
 * The page for step `index`: where it was shown before, its own route, the
 * link it follows on the current page, or the current page.
 */
export function stepPath(
  steps: readonly TourStep[],
  index: number,
  { locale, current, pages, follow }: { locale: string; current: string; pages: TourState['pages']; follow: (selector: string) => string | null },
): string {
  if (pages[index]) return pages[index];
  const route = steps[index]?.route;
  if (typeof route === 'string') return route === '/' ? `/${locale}` : `/${locale}${route}`;
  if (route) return follow(route.follow) ?? current;
  return current;
}

/** What the caption bubble shows for the current step. */
export function bubbleFor(content: TourContent, state: TourState, found: boolean) {
  const step = content.steps[state.step];
  return {
    id: step.id,
    caption: step.caption,
    hint: found ? step.actionHint : undefined,
    missing: !found,
    number: state.step + 1,
    total: content.steps.length,
    first: state.step === 0,
    last: state.step === content.steps.length - 1,
  };
}
