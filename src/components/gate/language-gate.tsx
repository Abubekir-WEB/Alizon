'use client';

import { useRouter } from 'next/navigation';
import { type MouseEvent, type ReactNode, useRef, useState } from 'react';
import { WelcomeOffer, type WelcomeOfferText } from '@/components/tour/welcome-offer';
import { type ChoosableLocale, saveLocaleChoice } from '@/lib/locale-choice';
import { parseTourState, TOUR_STORAGE_KEY } from '@/lib/tour';
import { createTourAudio } from '@/lib/tour-audio';

export type GateOption = {
  locale: ChoosableLocale;
  name: string;
  welcomeAudio: string;
  text: Required<WelcomeOfferText>;
};

/**
 * The three language buttons of the gate. They are links (/om?welcome=1), so
 * they work before this file loads; the proxy then remembers the choice. Once
 * it has loaded, a tap remembers the choice here, plays the welcome clip (the
 * tap is what lets the browser play sound), and offers the tour.
 */
/** `children`: the prompt in three languages, replaced by the welcome once a language is tapped. */
export function LanguageGate({ options, children }: { options: GateOption[]; children: ReactNode }) {
  const [chosen, setChosen] = useState<GateOption | null>(null);
  const audio = useRef(createTourAudio());
  const router = useRouter();

  const play = (option: GateOption) => {
    let muted = false;
    try {
      muted = parseTourState(localStorage.getItem(TOUR_STORAGE_KEY)).muted;
    } catch {}
    void audio.current.play(option.welcomeAudio, muted);
  };
  const choose = (event: MouseEvent, option: GateOption) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    saveLocaleChoice(option.locale);
    play(option);
    setChosen(option);
  };

  if (chosen) {
    return (
      <WelcomeOffer
        lang={chosen.locale}
        text={chosen.text}
        onPlay={() => play(chosen)}
        onYes={() => router.push(`/${chosen.locale}?tour=1`)}
        onSkip={() => router.push(`/${chosen.locale}`)}
      />
    );
  }
  return (
    <>
      {children}
      <ul className="flex flex-col gap-3">
        {options.map((option) => (
          <li key={option.locale}>
            <a
              href={`/${option.locale}?welcome=1`}
              lang={option.locale}
              hrefLang={option.locale}
              onClick={(event) => choose(event, option)}
              className="flex min-h-16 w-full items-center justify-center rounded-md bg-primary px-4 py-3 text-2xl font-semibold text-white hover:bg-primary-container active:bg-primary-container"
            >
              {option.name}
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}
