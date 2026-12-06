'use client';

import { type ReactNode, useLayoutEffect, useRef } from 'react';

/**
 * The page's <main id="main">, where "Skip to main content" leads.
 *
 * Next.js keeps visited pages in the document, hidden (React Activity), so each
 * kept page would repeat id="main" and the skip link could point at a hidden
 * copy. Activity runs Effect cleanups when it hides a page and the Effects
 * again when it shows it, so only the visible page carries the id. The server
 * HTML has the id, so the skip link also works before JavaScript loads.
 */
export function PageMain({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const main = ref.current;
    main?.setAttribute('id', 'main');
    return () => main?.removeAttribute('id');
  }, []);

  return (
    <main ref={ref} id="main" className={className}>
      {children}
    </main>
  );
}
