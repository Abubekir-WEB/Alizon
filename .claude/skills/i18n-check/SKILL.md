---
name: i18n-check
description: Check translations and layout for Amharic (am), Afaan Oromoo (om) and English (en) with next-intl. Use before finishing any UI change, when adding or editing user-facing text, or when asked to "check translations" or "check i18n".
---

# i18n check (am / om / en)

Report each item as PASS / FAIL with `file:line`. Do not invent translations silently.

## 1. No hard-coded text
- [ ] Search changed `.tsx`/`.ts` files for user-facing literals in JSX text, `placeholder`,
      `alt`, `aria-label`, `title`, toast/error messages and metadata. All must use next-intl.
- [ ] No string concatenation to build sentences; use ICU messages with variables
      (`{count, plural, ...}`, `{name}`), so word order can change per language.

## 2. Keys in sync
- [ ] Every key exists in `am`, `om` and `en` message files, with no extras and no empty values
      (`npm test` checks this in `src/i18n/messages.test.ts`; `_review` holds marks, not messages).
- [ ] Placeholders (`{name}`, `{count}`) match across all three locales.
- [ ] Plurals use ICU plural rules, not `count === 1 ? ... : ...`.

## 3. Translation quality flags
- [ ] Every `am`/`om` string Claude drafted or changed is marked under `_review` in its file
      (same key path, value `"needs native review"`) and listed in the report under
      **"Needs native review"** with key, English source and draft. Only a native speaker's
      approval removes a mark.
- [ ] Amharic uses Ethiopic script (no transliteration). Afaan Oromoo uses Qubee spelling.
- [ ] Money via the shared ETB formatter; dates/times via next-intl formatters, never hand-built.

## 4. Layout tolerance (DESIGN.md §5–6)
- [ ] At 390x844, check the changed screens in all three languages (`om` is usually longest,
      `am` tallest): nothing overflows, clips or overlaps; no sideways scroll; buttons grow instead
      of truncating; product names wrap to 2 lines. Layouts must still work at 360px wide.
- [ ] No fixed widths/heights on text containers; no `uppercase`, no letter-spacing.
- [ ] Ethiopic glyphs render (no boxes/tofu) with the system font stack; line-height ≥ 1.6 for `am`.
- [ ] `<html lang>` matches the locale; language switcher labels are in their own language.

With the Playwright MCP, open each changed page at a 390x844 viewport in `am`, `om` and `en`,
take screenshots and look at them before reporting.

## 5. Routing and fallbacks
- [ ] New routes work under every locale prefix; links keep the current locale.
- [ ] Missing-key behavior falls back to English in dev with a visible warning, never a raw key in production.

Finish with: missing keys per locale, hard-coded strings found, layout issues, and the
"Needs native review" list.
