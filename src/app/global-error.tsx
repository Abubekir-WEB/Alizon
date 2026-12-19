'use client';

import { GLOBAL_ERROR_TEXT } from '@/lib/error-text';
import './globals.css';

// Shown when the shop's own layout fails (Next.js global error). It replaces
// the whole page, so it brings its own <html>, and it can't tell the language
// for sure: it says the same thing in all three. Loaded on every page (DESIGN.md §8).
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="am">
      <body className="min-h-dvh bg-surface text-on-surface antialiased">
        <main className="mx-auto flex max-w-xl flex-col gap-4 px-4 pb-12 pt-6">
          {Object.entries(GLOBAL_ERROR_TEXT).map(([locale, text]) => (
            <section key={locale} lang={locale}>
              <h1 className="text-xl font-semibold text-primary-container">{text.title}</h1>
              <p>{text.text}</p>
            </section>
          ))}
          <button
            type="button"
            onClick={() => retry()}
            className="min-h-12 rounded-md bg-primary px-4 font-semibold text-white"
          >
            {Object.values(GLOBAL_ERROR_TEXT)
              .map((text) => text.retry)
              .join(' · ')}
          </button>
        </main>
      </body>
    </html>
  );
}
