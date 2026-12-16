'use client';

import { usePathname } from 'next/navigation';
import { type ComponentType, useEffect, useState, useSyncExternalStore } from 'react';
import { TOUR_STORAGE_KEY, type TourStart, tourStart } from '@/lib/tour-start';
import type { TourEngineProps, TourLabels } from './tour-engine';

type Props = { locale: string; labels: TourLabels };
type Open = { Engine: ComponentType<TourEngineProps>; start: TourStart; tapped: boolean; key: number };

/**
 * On every shop page, and kept small (DESIGN.md §8): the tour itself
 * (tour-engine.tsx) is downloaded only when it opens: a tour in progress, a
 * "Show me how to order" link (data-tour-start), the gate's ?tour=1 or
 * ?welcome=1, or the first visit to the cart. Renders nothing on the server.
 */
const subscribe = () => () => {};

export function TourLoader(props: Props) {
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  // After mount only: the page's address is read in the browser, never while prerendering.
  return mounted ? <Watch {...props} /> : null;
}

function Watch({ locale, labels }: Props) {
  const pathname = usePathname();
  const [open, setOpen] = useState<Open | null>(null);

  useEffect(() => {
    const load = (start: TourStart, tapped: boolean) =>
      import('./tour-engine').then(
        ({ TourEngine }) => setOpen({ Engine: TourEngine, start, tapped, key: Date.now() }),
        () => {},
      );
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element).closest?.('[data-tour-start]');
      if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      (link.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open');
      void load('start', true);
    };
    // Capture: before the link itself navigates (Next.js skips a click already handled).
    document.addEventListener('click', onClick, true);
    if (!open) {
      let start: TourStart | null = null;
      try {
        start = tourStart({ search: location.search, pathname, state: JSON.parse(localStorage.getItem(TOUR_STORAGE_KEY) ?? 'null') });
      } catch {}
      // A link from this shop was a tap: sound may play. A reload or a shared link was not.
      const fromShop = document.referrer.startsWith(location.origin + '/');
      if (start) void load(start, start === 'start' || start === 'welcome' ? fromShop : false);
    }
    return () => document.removeEventListener('click', onClick, true);
  }, [pathname, open]);

  if (!open) return null;
  const { Engine, key, ...rest } = open;
  return <Engine key={key} locale={locale} labels={labels} {...rest} onClose={() => setOpen(null)} />;
}
