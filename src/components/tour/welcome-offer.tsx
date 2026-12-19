'use client';

import { useEffect, useRef } from 'react';
import { outlineButton, primaryButton, textLink } from '@/components/ui/styles';

export type WelcomeOfferText = { caption?: string; offer: string; yes: string; skip: string; play: string };

/**
 * "Show me how to order?" with Yes and Skip, after the welcome caption (gate,
 * a gate link followed without JavaScript) or alone (first visit to the cart).
 * Its heading takes the focus, so screen readers start there.
 */
export function WelcomeOffer({
  lang,
  text,
  onYes,
  onSkip,
  onPlay,
}: {
  lang: string;
  text: WelcomeOfferText;
  onYes: () => void;
  onSkip: () => void;
  onPlay?: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  return (
    <section lang={lang} aria-labelledby="tour-offer" className="flex flex-col gap-3">
      {text.caption && (
        <p aria-live="polite" className="text-lg leading-relaxed">
          {text.caption}
        </p>
      )}
      <h2 id="tour-offer" ref={heading} tabIndex={-1} className="text-xl font-semibold text-primary-container outline-none">
        {text.offer}
      </h2>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onYes} className={`${primaryButton} flex-1`}>
          {text.yes}
        </button>
        <button type="button" onClick={onSkip} className={outlineButton}>
          {text.skip}
        </button>
      </div>
      {text.caption && onPlay && (
        <button type="button" onClick={onPlay} className={`${textLink} self-start`}>
          {text.play}
        </button>
      )}
    </section>
  );
}
