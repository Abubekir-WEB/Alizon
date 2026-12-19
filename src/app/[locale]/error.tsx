'use client';

import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};
const readText = () => document.getElementById('error-text')?.dataset;

// Shown in place of a page that failed to render (Next.js error boundary),
// inside the shop's layout. Its words come from the layout's
// <div id="error-text">, in the page's language, so this file (loaded on every
// page) stays tiny (DESIGN.md §8). In production the error carries no details;
// the server log has it (by `digest`).
export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  // Read after the page loads: Next renders this on the server first, where there is no document.
  const text = useSyncExternalStore(subscribe, readText, () => undefined);
  return (
    <main id="main" className="mx-auto flex max-w-xl flex-col gap-4 px-4 pb-12 pt-6">
      <h1 className="text-2xl font-semibold text-primary-container">{text?.title}</h1>
      <p>{text?.text}</p>
      <button
        type="button"
        onClick={() => retry()}
        className="inline-flex min-h-12 items-center justify-center rounded-md bg-primary px-4 font-semibold text-white"
      >
        {text?.retry}
      </button>
      {/* A full page load, in case the app's own navigation is what failed. */}
      <a
        href={`/${text ? document.documentElement.lang : ''}`}
        className="inline-flex min-h-12 items-center text-primary underline underline-offset-4"
      >
        {text?.home}
      </a>
    </main>
  );
}
