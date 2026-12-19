'use client';

import { usePathname, useRouter } from 'next/navigation';
import { Component, type ReactNode, type Ref, useCallback, useEffect, useRef, useState } from 'react';
import { outlineButton, primaryButton, textLink } from '@/components/ui/styles';
import {
  bubbleFor,
  parseTourState,
  stepPath,
  TOUR_STORAGE_KEY,
  type TourAction,
  type TourContent,
  type TourStart,
  type TourState,
  tourReducer,
} from '@/lib/tour';
import { createTourAudio } from '@/lib/tour-audio';
import { WelcomeOffer } from './welcome-offer';

/** Button and status text, translated on the server (the layout). `progress` is "Step {step} of {total}". */
export type TourLabels = Record<
  'label' | 'offer' | 'yes' | 'skip' | 'next' | 'back' | 'finish' | 'close' | 'mute' | 'unmute' | 'play' | 'resume' | 'progress' | 'missing' | 'loading',
  string
>;

export type TourEngineProps = {
  locale: string;
  labels: TourLabels;
  start: TourStart;
  /** A tap led here (in this page, or the link just followed): sound may play without another. */
  tapped: boolean;
  onClose: () => void;
};

// One chunk per language: only the visitor's text is downloaded.
const CONTENT: Record<string, () => Promise<{ default: unknown }>> = {
  am: () => import('../../../content/tour.am.json'),
  om: () => import('../../../content/tour.om.json'),
  en: () => import('../../../content/tour.en.json'),
};

const WAIT_FOR_TARGET_MS = 8000;

/** The tour never breaks the page: any error inside it just ends the tour. */
export function TourEngine(props: TourEngineProps) {
  return (
    <Boundary>
      <Engine {...props} />
    </Boundary>
  );
}

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function readState(): TourState {
  try {
    return parseTourState(localStorage.getItem(TOUR_STORAGE_KEY));
  } catch {
    return parseTourState(null);
  }
}

function saveState(state: TourState) {
  try {
    localStorage.setItem(TOUR_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // No storage (private mode): the tour still works, it just won't survive a reload.
  }
}

/** The visible copy of an element: Next.js keeps pages visited before in the document, hidden. */
function findVisible(selector: string): HTMLElement | null {
  for (const element of document.querySelectorAll<HTMLElement>(selector)) {
    if (element.getClientRects().length > 0) return element;
  }
  return null;
}

type Box = { top: number; left: number; width: number; height: number };

function boxOf(element: Element): Box {
  const rect = element.getBoundingClientRect();
  return { top: rect.top + scrollY - 4, left: rect.left + scrollX - 4, width: rect.width + 8, height: rect.height + 8 };
}

function Engine({ locale, labels, start, tapped, onClose }: TourEngineProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [content, setContent] = useState<TourContent | null>(null);
  const [state, setState] = useState<TourState>(() => {
    let initial = readState();
    if (start === 'start') initial = tourReducer(initial, { type: 'start' });
    if (/^\/[a-z]{2}\/cart$/.test(location.pathname)) initial = tourReducer(initial, { type: 'cartOffered' });
    saveState(initial);
    return initial;
  });
  const [offer, setOffer] = useState<'welcome' | 'cart' | null>(
    start === 'welcome' ? 'welcome' : start === 'cart-offer' ? 'cart' : null,
  );
  // What was found for which step and page: element, or null when it isn't there.
  const [found, setFound] = useState<{ key: string; element: HTMLElement | null } | null>(null);
  const [boxed, setBoxed] = useState<{ element: HTMLElement; box: Box } | null>(null);
  const [hintKey, setHintKey] = useState<string | null>(null);
  const audio = useRef(createTourAudio());
  const mayPlay = useRef(tapped);
  const bubble = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  // Saved at once, not in a state update: Skip and Finish close the tour in the
  // same tap, and an update to a closing component is dropped.
  const latest = useRef(state);
  const act = useCallback((action: TourAction) => {
    latest.current = tourReducer(latest.current, action);
    saveState(latest.current);
    setState(latest.current);
  }, []);
  /** Every button calls this first: the tap lets later steps play their sound. */
  const tap = () => {
    mayPlay.current = true;
  };
  const play = (src: string | undefined) => {
    if (src && mayPlay.current) void audio.current.play(src, state.muted);
  };
  /** Opens the page of `next.step` (recorded, so Back and a reload return there). */
  const show = (next: TourState, steps: TourContent['steps']) => {
    const path = stepPath(steps, next.step, {
      locale,
      current: location.pathname,
      pages: next.pages,
      follow: (selector) => findVisible(selector)?.getAttribute('href') ?? null,
    });
    act({ type: 'visit', step: next.step, path });
    if (path !== location.pathname) router.push(path);
  };
  const move = (action: TourAction) => {
    act(action);
    const next = latest.current;
    if (next.status === 'running' && content) show(next, content.steps);
  };

  // Load this language's steps; take ?tour / ?welcome out of the address so a reload resumes instead.
  useEffect(() => {
    let live = true;
    const player = audio.current;
    CONTENT[locale]?.().then(
      (module) => {
        if (!live) return;
        const loaded = module.default as TourContent;
        setContent(loaded);
        const saved = readState();
        if (saved.status === 'running' && offer === null) show(saved, loaded.steps);
      },
      () => live && onClose(),
    );
    const url = new URL(location.href);
    if (url.searchParams.has('tour') || url.searchParams.has('welcome')) {
      url.searchParams.delete('tour');
      url.searchParams.delete('welcome');
      history.replaceState(history.state, '', url);
    }
    return () => {
      live = false;
      player.stop();
    };
    // Once, when the engine opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const running = state.status === 'running' && offer === null && content !== null;
  const step = running ? content.steps[state.step] : undefined;
  const key = `${state.step}@${pathname}`;
  const onStepPage = running && state.pages[state.step] === pathname;
  // undefined: still looking (or on the way to the page); null: not on this page.
  const target = onStepPage && found?.key === key ? found.element : undefined;
  const box = target && boxed?.element === target ? boxed.box : null;
  const hint = hintKey === key;

  // On the step's page, wait for its element (slow networks), then show and say the step.
  useEffect(() => {
    if (!onStepPage || !content) return;
    const current = content.steps[state.step];
    const started = Date.now();
    const timer = setInterval(() => {
      const element = findVisible(current.target);
      if (!element && Date.now() - started < WAIT_FOR_TARGET_MS) return;
      clearInterval(timer);
      setFound({ key, element });
      if (element) {
        const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
        // From 1024 px the header is pinned: stop below it, not under it.
        const header = findVisible('header');
        const pinned = header && getComputedStyle(header).position === 'sticky' ? header.offsetHeight : 0;
        scrollTo({ top: Math.max(0, element.getBoundingClientRect().top + scrollY - 16 - pinned), behavior: reduced ? 'auto' : 'smooth' });
      }
      heading.current?.focus({ preventScroll: true });
      play(current.audio);
      const upcoming = content.steps[state.step + 1];
      if (upcoming?.audio) audio.current.preload(upcoming.audio);
    }, 200);
    return () => clearInterval(timer);
    // play() reads the latest mute setting; it is not a reason to look again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onStepPage, key, content, state.step]);

  // Keep the highlight on the element as the page settles (images, fonts) or turns.
  useEffect(() => {
    if (!target) return;
    const update = () => setBoxed(target.isConnected ? { element: target, box: boxOf(target) } : null);
    const first = requestAnimationFrame(update);
    const timer = setInterval(update, 500);
    addEventListener('resize', update);
    return () => {
      cancelAnimationFrame(first);
      clearInterval(timer);
      removeEventListener('resize', update);
    };
  }, [target]);

  // A tap on the highlighted element only explains it (nothing is added, chosen or
  // sent); a tap anywhere else, or Escape, pauses the tour.
  useEffect(() => {
    if (!running) return;
    const onClick = (event: MouseEvent) => {
      const clicked = event.target as Node;
      if (bubble.current?.contains(clicked)) return;
      if (target?.contains(clicked)) {
        event.preventDefault();
        event.stopPropagation();
        setHintKey(key);
        return;
      }
      audio.current.stop();
      act({ type: 'pause' });
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      audio.current.stop();
      act({ type: 'pause' });
    };
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey);
    // Room below the page, so the last element can scroll above the caption.
    document.body.style.paddingBottom = '50vh';
    return () => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey);
      document.body.style.paddingBottom = '';
    };
  }, [running, target, key, act]);

  if (!content) return null;

  const close = () => {
    audio.current.stop();
    onClose();
  };

  if (offer) {
    return (
      <Card labelledBy="tour-offer">
        <WelcomeOffer
          lang={locale}
          text={{ caption: offer === 'welcome' ? content.welcome.caption : undefined, offer: labels.offer, yes: labels.yes, skip: labels.skip, play: labels.play }}
          onPlay={() => {
            tap();
            play(content.welcome.audio);
          }}
          onYes={() => {
            tap();
            setOffer(null);
            move({ type: 'start' });
          }}
          onSkip={() => {
            act({ type: 'skip' });
            close();
          }}
        />
      </Card>
    );
  }

  if (state.status === 'paused') {
    return (
      <div lang={locale} className="fixed bottom-3 right-3 z-50 flex gap-2 pb-[env(safe-area-inset-bottom)]">
        <button
          type="button"
          onClick={() => {
            tap();
            move({ type: 'resume' });
          }}
          className={`${primaryButton} shadow-md`}
        >
          {labels.resume}
        </button>
        <button
          type="button"
          onClick={() => {
            act({ type: 'skip' });
            close();
          }}
          className={`${outlineButton} shadow-md`}
        >
          {labels.skip}
        </button>
      </div>
    );
  }

  if (state.status === 'done') {
    return (
      <Card>
        <section lang={locale} aria-labelledby="tour-title" className="flex flex-col gap-3">
          <h2 id="tour-title" className="text-xl font-semibold text-primary-container">
            {labels.label}
          </h2>
          <p aria-live="polite" className="text-lg leading-relaxed">
            {content.finish.caption}
          </p>
          <button
            type="button"
            onClick={() => {
              act({ type: 'close' });
              close();
            }}
            className={primaryButton}
          >
            {labels.finish}
          </button>
        </section>
      </Card>
    );
  }

  if (!running || !step) return null;
  const view = bubbleFor(content, state, target !== null);
  const progress = labels.progress.replace('{step}', String(view.number)).replace('{total}', String(view.total));
  return (
    <>
      {box && (
        <div
          aria-hidden
          data-tour-highlight
          className="pointer-events-none absolute z-40 rounded-md outline-4 outline-accent shadow-[0_0_0_200vmax_color-mix(in_srgb,var(--color-on-surface)_45%,transparent)] motion-safe:transition-[top,left,width,height] motion-safe:duration-200"
          style={box}
        />
      )}
      <Card ref={bubble}>
        <section lang={locale} aria-labelledby="tour-title" className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h2 id="tour-title" ref={heading} tabIndex={-1} className="font-semibold text-primary-container outline-none">
              {labels.label} <span className="font-normal text-on-surface-variant">· {progress}</span>
            </h2>
            <button
              type="button"
              aria-pressed={state.muted}
              onClick={() => {
                tap();
                if (!state.muted) audio.current.stop();
                act({ type: 'mute', muted: !state.muted });
              }}
              className={`${textLink} text-sm`}
            >
              {state.muted ? labels.unmute : labels.mute}
            </button>
          </div>
          <p aria-live="polite" className="text-lg leading-relaxed">
            {target === undefined ? labels.loading : view.caption}
          </p>
          {view.missing && target === null && <p className="text-on-surface-variant">{labels.missing}</p>}
          {hint && view.hint && (
            <p role="status" className="rounded-md bg-accent px-3 py-2 font-semibold">
              {view.hint}
            </p>
          )}
          <ol aria-hidden className="flex gap-1.5">
            {content.steps.map((item, i) => (
              <li key={item.id} className={`h-1.5 flex-1 rounded-full ${i <= state.step ? 'bg-primary' : 'bg-outline-variant'}`} />
            ))}
          </ol>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={view.first}
              onClick={() => {
                tap();
                move({ type: 'back' });
              }}
              className={`${outlineButton} disabled:invisible`}
            >
              {labels.back}
            </button>
            <button
              type="button"
              onClick={() => {
                tap();
                move({ type: 'next', total: view.total });
                if (view.last) play(content.finish.audio);
              }}
              className={`${primaryButton} flex-1`}
            >
              {view.last ? labels.finish : labels.next}
            </button>
          </div>
          <div className="flex justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                act({ type: 'skip' });
                close();
              }}
              className={textLink}
            >
              {labels.skip}
            </button>
            {step.audio && (
              <button
                type="button"
                onClick={() => {
                  tap();
                  play(step.audio);
                }}
                className={textLink}
              >
                {labels.play}
              </button>
            )}
          </div>
        </section>
      </Card>
    </>
  );
}

/** The caption card, fixed at the bottom of the screen above the page. */
function Card({ children, ref, labelledBy = 'tour-title' }: { children: ReactNode; ref?: Ref<HTMLDivElement>; labelledBy?: string }) {
  return (
    <div ref={ref} role="dialog" aria-modal="false" aria-labelledby={labelledBy} className="fixed inset-x-0 bottom-0 z-50 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto max-w-xl rounded-md border border-outline-variant bg-surface p-4 shadow-md">{children}</div>
    </div>
  );
}
