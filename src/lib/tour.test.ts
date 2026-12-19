import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  bubbleFor,
  INITIAL_TOUR,
  parseTourState,
  TOUR_TARGETS,
  type TourAction,
  type TourContent,
  tourReducer,
  type TourState,
  stepPath,
  tourStart,
} from './tour';

const content = (locale: string): TourContent => JSON.parse(readFileSync(`content/tour.${locale}.json`, 'utf8'));
const en = content('en');
const total = en.steps.length;
const run = (...actions: TourAction[]) => actions.reduce(tourReducer, INITIAL_TOUR);

describe('tour steps', () => {
  it('step forward and back, and stop at both ends', () => {
    let state = run({ type: 'start' });
    expect(state).toMatchObject({ status: 'running', step: 0 });
    state = tourReducer(state, { type: 'back' });
    expect(state.step).toBe(0);
    for (let i = 1; i < total; i++) state = tourReducer(state, { type: 'next', total });
    expect(state).toMatchObject({ status: 'running', step: total - 1 });
    state = tourReducer(state, { type: 'back' });
    expect(state.step).toBe(total - 2);
    state = tourReducer(tourReducer(state, { type: 'next', total }), { type: 'next', total });
    expect(state.status).toBe('done');
    expect(tourReducer(state, { type: 'close' }).status).toBe('off');
  });

  it('can be skipped at any step and started again from the first', () => {
    const skipped = run({ type: 'start' }, { type: 'next', total }, { type: 'skip' });
    expect(skipped.status).toBe('skipped');
    expect(tourReducer(skipped, { type: 'next', total }).step).toBe(1);
    const again = tourReducer(skipped, { type: 'start' });
    expect(again).toMatchObject({ status: 'running', step: 0, pages: {} });
  });

  it('pauses on a tap elsewhere and resumes at the same step', () => {
    const paused = run({ type: 'start' }, { type: 'next', total }, { type: 'pause' });
    expect(paused).toMatchObject({ status: 'paused', step: 1 });
    expect(tourReducer(paused, { type: 'next', total }).step).toBe(1);
    expect(tourReducer(paused, { type: 'resume' })).toMatchObject({ status: 'running', step: 1 });
    // Only a running tour pauses, only a paused one resumes.
    expect(tourReducer(INITIAL_TOUR, { type: 'pause' }).status).toBe('off');
    expect(tourReducer(INITIAL_TOUR, { type: 'resume' }).status).toBe('off');
  });

  it('remembers mute and the cart offer across tours', () => {
    const state = run({ type: 'mute', muted: true }, { type: 'cartOffered' }, { type: 'start' }, { type: 'skip' }, { type: 'start' });
    expect(state).toMatchObject({ muted: true, cartOffered: true, status: 'running' });
  });
});

describe('resuming after a reload', () => {
  it('reads back what was saved', () => {
    const saved = run({ type: 'start' }, { type: 'visit', step: 0, path: '/om' }, { type: 'next', total }, { type: 'mute', muted: true });
    expect(parseTourState(JSON.stringify(saved))).toEqual(saved);
  });

  it('starts over from anything unreadable', () => {
    for (const raw of [null, '', '{', '[]', 'null', '{"status":"flying","step":0}', JSON.stringify({ ...INITIAL_TOUR, step: -1 })]) {
      expect(parseTourState(raw)).toEqual(INITIAL_TOUR);
    }
  });

  it('opens the right thing for the address and the saved state', () => {
    const at = (search: string, pathname: string, state: TourState = INITIAL_TOUR) => tourStart({ search, pathname, state });
    expect(at('?tour=1', '/am')).toBe('start');
    expect(at('?welcome=1', '/om')).toBe('welcome');
    expect(at('', '/en/categories/teff', run({ type: 'start' }))).toBe('resume');
    expect(at('', '/en', run({ type: 'start' }, { type: 'pause' }))).toBe('resume');
    expect(at('', '/en')).toBeNull();
    // The cart offers the tour once, and not to someone who finished it.
    expect(at('', '/am/cart')).toBe('cart-offer');
    expect(at('', '/am/cart', run({ type: 'cartOffered' }))).toBeNull();
    expect(at('', '/am/cart', run({ type: 'start' }, ...Array(total).fill({ type: 'next', total })))).toBeNull();
    expect(at('', '/am/cart', run({ type: 'start' }, { type: 'skip' }))).toBe('cart-offer');
    expect(at('', '/am/checkout')).toBeNull();
    // The loader reads the saved state loosely: nothing saved, or something odd, is a first visit.
    expect(tourStart({ search: '', pathname: '/am/cart', state: null })).toBe('cart-offer');
    expect(tourStart({ search: '', pathname: '/am', state: { status: 'running' } })).toBe('resume');
    expect(tourStart({ search: '', pathname: '/am', state: { status: 42 } })).toBeNull();
  });
});

describe('pages and missing elements', () => {
  const follow = (selector: string) => (selector.includes('categories') ? '/om/categories/teff' : null);
  const where = (index: number, pages: TourState['pages'] = {}, find = follow) =>
    stepPath(en.steps, index, { locale: 'om', current: '/om/now', pages, follow: find });

  it('goes to each step page in the visitor language', () => {
    expect(where(0)).toBe('/om');
    expect(where(1)).toBe('/om/now');
    expect(where(2)).toBe('/om/categories/teff');
    expect(where(3)).toBe('/om/now');
    expect(where(5)).toBe('/om/checkout/tour');
    expect(where(10)).toBe('/om/orders');
  });

  it('goes back to the page a step was shown on', () => {
    expect(where(3, { 3: '/om/categories/fruit' })).toBe('/om/categories/fruit');
  });

  it('stays on the page when there is no link to follow (empty catalog)', () => {
    expect(where(2, {}, () => null)).toBe('/om/now');
  });

  it('explains a missing element instead of hinting at it', () => {
    const state = run({ type: 'start' }, { type: 'next', total }, { type: 'next', total }, { type: 'next', total });
    expect(bubbleFor(en, state, true)).toMatchObject({ id: 'add-to-cart', missing: false, hint: en.steps[3].actionHint, number: 4, total });
    expect(bubbleFor(en, state, false)).toMatchObject({ id: 'add-to-cart', missing: true, hint: undefined, caption: en.steps[3].caption });
    expect(bubbleFor(en, run({ type: 'start' }), true)).toMatchObject({ first: true, last: false });
  });
});

describe('tour content (content/tour.*.json)', () => {
  const files = { en, am: content('am'), om: content('om') };
  const shape = (c: TourContent) =>
    c.steps.map(({ id, order, route, target }) => ({ id, order, route, target }));

  it('has the same steps, in order, in every language', () => {
    expect(en.steps.map((step) => step.order)).toEqual(en.steps.map((_, i) => i + 1));
    for (const [locale, c] of Object.entries(files)) {
      expect(c.locale).toBe(locale);
      expect(shape(c)).toEqual(shape(en));
      expect(c.steps.map((step) => Boolean(step.actionHint))).toEqual(en.steps.map((step) => Boolean(step.actionHint)));
    }
  });

  it('points only at known data-tour targets', () => {
    for (const step of en.steps) {
      expect(TOUR_TARGETS.map((target) => `[data-tour="${target}"]`)).toContain(step.target);
    }
  });

  it('has text for every clip, and its audio file (optional for a step) in its own language folder', () => {
    for (const [locale, c] of Object.entries(files)) {
      for (const [id, clip] of [['welcome', c.welcome], ...c.steps.map((step) => [step.id, step] as const), ['finish', c.finish]] as const) {
        expect(clip.caption.trim(), `${locale} ${id}`).not.toBe('');
        if (clip.audio === undefined && id !== 'welcome' && id !== 'finish') continue;
        expect(clip.audio).toBe(`/audio/${locale}/${id}.mp3`);
        expect(existsSync(`public${clip.audio}`), clip.audio).toBe(true);
      }
    }
  });

  it('keeps English captions short enough to say in about 10 seconds', () => {
    for (const clip of [en.welcome, ...en.steps, en.finish]) expect(clip.caption.length, clip.caption).toBeLessThanOrEqual(140);
  });

  it('marks drafted Amharic and Afaan Oromoo text for native review, and never English', () => {
    expect([en.welcome, ...en.steps, en.finish].some((clip) => clip.review)).toBe(false);
    for (const c of [files.am, files.om]) {
      for (const clip of [c.welcome, ...c.steps, c.finish]) {
        if (clip.review !== undefined) expect(clip.review).toBe('needs native review');
      }
    }
  });
});

describe('data-tour targets (TOUR_TARGETS)', () => {
  it('are all still on an element in the shop (never renamed or removed)', () => {
    const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.tsx'));
    const source = files.map((file) => readFileSync(`src/${file}`, 'utf8')).join('\n');
    for (const target of TOUR_TARGETS) {
      expect(source.includes(`data-tour="${target}"`) || source.includes(`'${target}'`), target).toBe(true);
    }
  });
});
