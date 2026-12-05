---
name: i18n-check
description: Check translations and layout for Amharic (am), Afaan Oromo (om) and English (en) with next-intl. Use before finishing any UI change, when adding or editing user-facing text, or when asked to "check translations" or "check i18n".
---

# i18n check (am / om / en)

Report each item as PASS / FAIL with `file:line`. Do not invent translations silently.

## 1. No hard-coded text
- [ ] Search changed `.tsx`/`.ts` files for user-facing literals in JSX text, `placeholder`,
      `alt`, `aria-label`, `title`, toast/error messages and metadata. All must use next-intl.
- [ ] No string concatenation to build sentences; use ICU messages with variables
      (`{count, plural, ...}`, `{name}`), so word order can change per language.

## 2. Keys in sync
- [ ] Every key exists in `am`, `om` and `en` message files, with no extras and no empty values.
      Compare the flattened key sets of the three files and list missing/extra keys per locale.
- [ ] Placeholders (`{name}`, `{count}`) match across all three locales.
- [ ] Plurals use ICU plural rules, not `count === 1 ? ... : ...`.

## 3. Translation quality flags
- [ ] Any `am` or `om` text Claude drafted is listed in the report under
      **"Needs native-speaker review"** with key, English source and draft.
- [ ] Amharic uses Ethiopic script (no transliteration). Oromo uses Qubee spelling.
- [ ] Money via the shared ETB formatter; dates/times via next-intl formatters, never hand-built.

## 4. Layout tolerance (DESIGN.md §5–6)
- [ ] At 360px wide, check the changed screens in `om` (longest) and `am` (tallest):
      nothing overflows, clips or overlaps; buttons grow instead of truncating; product names wrap to 2 lines.
- [ ] No fixed widths/heights on text containers; no `uppercase`, no letter-spacing.
- [ ] Ethiopic glyphs render (no boxes/tofu) with the system font stack; line-height ≥ 1.6 for `am`.
- [ ] `<html lang>` matches the locale; language switcher labels are in their own language.

If the Playwright MCP is available, take 360px screenshots in `am` and `om` of each changed page
and look at them before reporting.

## 5. Routing and fallbacks
- [ ] New routes work under every locale prefix; links keep the current locale.
- [ ] Missing-key behavior falls back to English in dev with a visible warning, never a raw key in production.

Finish with: missing keys per locale, hard-coded strings found, layout issues, and the
"Needs native-speaker review" list.
