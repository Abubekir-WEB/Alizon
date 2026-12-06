# DESIGN.md — Alizon

This file is the single source of truth for how the site looks and behaves.
It **overrides** generic design skills (including `frontend-design`): no "bold aesthetic risk",
no decorative motion, no trend effects. Consistency and speed win over novelty.

## 1. Who we design for

- **Ethiopian shoppers on mid-range Android phones**, often on slow or expensive mobile data
  (3G / weak 4G), sometimes in bright sunlight.
- **Mixed literacy**: some users read fluently, some read slowly, some rely on pictures and numbers.
  Every important action must be understandable from an icon + short label + picture.
- **Three languages**: Amharic `am` (Ethiopic script, default), Afaan Oromo `om` (Latin script, Qubee),
  English `en`.

## 2. Tone

Warm, trustworthy, simple. Talk like a helpful neighborhood shopkeeper.
- Short sentences, everyday words, active voice. "Add to cart", not "Proceed with item selection".
- Always say what happens next ("We will call you before delivery").
- Errors explain what went wrong and how to fix it. No blame, no jargon, no error codes alone.
- Trust signals where money is involved: clear total, delivery fee shown before checkout,
  payment method logos, "Pay on bank transfer" instructions in plain steps.

## 3. Brand

- **Wordmark**: text only, "Alizon" (Latin letters in every locale), in Primary `#142B4A`, semibold. No logo image needed.
  It must render in all three languages without breaking the header.
- **Palette: Deep Navy + Electric Blue.** Use these tokens everywhere. Never introduce new colors
  in components; add a token here first.

| Token | Hex | Use |
|---|---|---|
| `primary` | `#142B4A` | Header, footer, wordmark, headings, selected states |
| `action` | `#2563EB` | Buttons, links, focus ring, active tab |
| `accent` | `#38BDF8` | Highlights on navy, badges with navy text, small decorative marks |
| `bg` | `#F8FAFC` | Page background |
| `card` | `#FFFFFF` | Cards, sheets, inputs, modals |
| `text` | `#172033` | Body text, prices |
| `text-muted` | `#64748B` | Secondary text, helper text, input borders |
| `border` | `#E2E8F0` | Card and divider lines (decorative only) |

Status colors (functional only, never decorative): `success #15803D`, `warning #B45309`,
`error #B91C1C`. Each is ≥ 5:1 on white. Always pair with an icon and text.

### Contrast rules (measured, WCAG 2.2)
- `text` on `bg`/`card`: 15.6–16.3:1 ✅ · `text-muted` on `card` 4.76:1, on `bg` 4.55:1 ✅ (just passes;
  never use it for prices or text under 14px).
- White on `action` 5.17:1 ✅ · `action` as link text 4.94–5.17:1 ✅ · white on `primary` 14.25:1 ✅
- ❌ **`accent` must never be text on white/`bg`** (2.14:1) and **never carry white text** (2.14:1).
  Use it on `primary` backgrounds (6.65:1) or as a fill behind `primary` text (6.65:1).
- ❌ `border` (1.23:1) is too faint for form controls. **Inputs, checkboxes and radios use a
  `text-muted` border** (4.76:1) so they are visible in sunlight.

## 4. Consistency ("same thing, same place, every page")

Like the large marketplaces, users should learn the site once. Our look is our own; the
predictability is the lesson.
- One header on every page: wordmark, language switcher, search, cart with item count.
- One product card everywhere: photo → name → unit/size → **price** → "Add" button. Same order,
  same sizes, same positions, on home, category, search and "buy again".
- Price always in the same place and style. Cart total always visible on cart and checkout.
- One button style per role: `action` filled = main action (one per screen); outlined = secondary;
  text link = tertiary. Never two filled buttons side by side.
- Same spacing scale (4px base: 4, 8, 12, 16, 24, 32), same radius (8px cards, 8px buttons,
  full for chips), one subtle shadow for raised elements only.

## 5. Layout and touch

- Design at **360px wide first**, then scale up. No horizontal scrolling of the page.
- **Touch targets ≥ 48×48px** with ≥ 8px between them. Quantity steppers use large − / + buttons.
- Main action sits in a sticky bottom bar on product, cart and checkout pages (thumb reach).
- Icons always have a visible text label for actions. Never rely on color alone.
- Forms: one column, large inputs, labels above fields, numeric keyboard for phone numbers,
  Ethiopian phone format hint (`09… / 07…`). Ask for the minimum.

## 6. Languages and scripts

- **Layouts must tolerate text length changes.** Afaan Oromo labels are often 30–50% longer than
  English; Amharic is often shorter but taller. No fixed-width buttons, no single-line truncation of
  product names (allow 2 lines), no text inside images.
- Test every screen in `om` (longest) and `am` (tallest) at 360px before calling it done.
- **Ethiopic rendering**: font stack `system-ui, "Noto Sans Ethiopic", "Nyala", "Ebrima", sans-serif`:
  Latin text uses the phone's own UI font, and Ethiopic characters fall through to an Ethiopic font
  (Android ships Noto Sans Ethiopic; Windows has Nyala/Ebrima), so no web font download by default. Base size 16px
  (Amharic body ≥ 17px), line-height ≥ 1.6 for Amharic, 1.5 for Latin. No letter-spacing,
  no faux bold, no `text-transform: uppercase` on any locale.
- Set `lang` on `<html>` per locale. Language switcher shows each language in its own name
  (አማርኛ · Afaan Oromoo · English), never flags.
- Numbers: Western digits for prices, quantities and phone numbers.
- **Times use the Ethiopian clock** (client decision): hours count from 6 AM, so 9:00 AM
  international = 3:00 Ethiopian. Always add the part of day so times can't be misread:
  `am` ጠዋት (morning) / ከሰዓት (afternoon) / ማታ (evening); same idea in `om` and `en`.
  Example slot: "ጠዋት 3:00–5:00". In `en` also show the international time in brackets,
  e.g. "Morning 3:00–5:00 (9–11 AM)".
- Store every time as UTC (`timestamptz`) and convert to the Ethiopian clock only in one shared
  display formatter, with unit tests (incl. the 6 AM / 6 PM boundaries).
- **Open question for the client**: calendar dates in Ethiopian or Gregorian calendar?

## 7. Prices (ETB)

- Money is stored as integer santim; the UI formats it with one shared formatter.
- Display format: **`ETB 1,250.00` in every locale** (client decision), Western digits,
  comma thousands separator, always two decimals.
- Price is the most prominent text on a product card (`text`, semibold, ≥ 18px), with unit beside it
  ("per kg", "1 L"). Discounts show the old price struck through in `text-muted` next to the new one.
- Delivery fee and total are shown **before** the customer commits to pay. No surprise fees.

## 8. Performance budget (slow data first)

| Budget | Target |
|---|---|
| JS on first load per route | ≤ 150 KB gzipped |
| Total transfer, first view of home/category | ≤ 500 KB |
| Product thumbnail | ≤ 30 KB (AVIF/WebP, sized to the slot) |
| Largest Contentful Paint | < 2.5 s on throttled "Slow 4G", mid-range Android |
| Lighthouse mobile performance | ≥ 90 |
| Web fonts | 0 by default; any added font needs approval and subsetting |

- Server-render pages; ship client JS only for interactive parts (cart, steppers, search).
- Lazy-load images below the fold; always set width/height to avoid layout shift.
- No carousels that auto-advance, no autoplay video, no animation libraries, no third-party chat
  widgets or trackers without approval.
- **Minimal animation**: only short (≤ 150ms) transitions that respond to a user action
  (button press, sheet open, item added). Respect `prefers-reduced-motion`.
- Pages must still be usable if images fail to load (alt text, names and prices are text).

## 9. Accessibility floor

Visible focus ring (`action`, 2px) on every interactive element; keyboard and screen-reader
usable; form errors announced and tied to fields; content readable at 200% zoom.
