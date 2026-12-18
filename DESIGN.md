# DESIGN.md — Alizon

This file is the single source of truth for how the site looks and behaves.
It **overrides** generic design skills (including `frontend-design`): no "bold aesthetic risk",
no decorative motion, no trend effects. Consistency and speed win over novelty.

## 1. Who we design for

- **Shoppers in Jimma** (Oromia region) on mid-range Android phones, often on slow or expensive
  mobile data (3G / weak 4G), sometimes in bright sunlight. Delivery areas, slots and addresses are
  designed for Jimma first.
- **Mixed literacy**: some users read fluently, some read slowly, some rely on pictures and numbers.
  Every important action must be understandable from an icon + short label + picture.
- **Three languages**: English `en` (default, client decision), Afaan Oromoo `om` (Latin script,
  Qubee), Amharic `am` (Ethiopic script). In Jimma, Afaan Oromoo is the most widely spoken language
  and Amharic is widely understood, so both get the same care as English.

## 2. Tone

Warm, trustworthy, simple. Talk like a helpful neighborhood shopkeeper.
- Short sentences, everyday words, active voice. "Add to cart", not "Proceed with item selection".
- Always say what happens next ("We will call you before delivery").
- Errors explain what went wrong and how to fix it. No blame, no jargon, no error codes alone.
- Trust signals where money is involved: clear total, delivery fee shown before checkout,
  payment method logos, "Pay on bank transfer" instructions in plain steps.

## 3. Brand

- **Wordmark**: text only, "Alizon" (Latin letters in every locale), in `primary`, semibold.
  **No logo yet** (client decision). The favicon `src/app/icon.svg` is a placeholder letter "A" on
  `primary-dark`. The wordmark must render in all three languages without breaking the header.
- **Palette: green + warm cream (client palette).** Colors are defined **in one place only**: the
  `@theme static` block in `src/app/globals.css`, which creates both the Tailwind classes
  (`bg-primary`, `text-text-muted`, …) and CSS variables (`var(--color-primary)`). Change a value
  there and the whole site follows. Never write a hex value anywhere else (except `icon.svg`).
  `npm test` re-checks the contrast of every allowed pair below.

| Token | Hex | Use |
|---|---|---|
| `primary` | `#1F7A4D` | Brand, wordmark, main buttons (white text), links, selected states |
| `primary-dark` | `#145A38` | Pressed/hover states, header bar, headings, focus ring (white text only) |
| `accent` | `#F59E0B` | Badges and highlights (discounts, "new"), warnings. **Dark `text` on it only; never as text** |
| `background` | `#FBF8F1` | Page background |
| `text` | `#1C1C1A` | Body text, prices |
| `success` | `#2E9E5B` | Success icons, large text, fills with dark `text`. **Not body text** |
| `error` | `#C73A2E` | Error text, error banners (white text) |
| `surface`\* | `#FFFFFF` | Cards, inputs, sheets |
| `white`\* | `#FFFFFF` | Text on `primary`, `primary-dark` and `error` fills |
| `text-muted`\* | `#6B675E` | Secondary and helper text, form-input borders |
| `border`\* | `#E5DED0` | Card and divider lines (decorative only) |

\* Neutrals added for roles the client palette doesn't cover. There is no separate warning color:
warnings use an `accent` fill with `text`, a warning icon and words. Status is never shown by color alone.

### Contrast (measured, WCAG 2.2 AA: 4.5:1 body text, 3:1 large text, icons and borders)

| Pair | Ratio | Verdict |
|---|---|---|
| `text` on `background` / `surface` | 16.09 / 17.07 | ✅ body text |
| `text-muted` on `background` / `surface` | 5.31 / 5.63 | ✅ body text |
| `primary` on `background` / `surface` | 5.01 / 5.32 | ✅ body text, links |
| `primary-dark` on `background` / `surface` | 7.77 / 8.24 | ✅ body text |
| `error` on `background` / `surface` | 4.86 / 5.16 | ✅ body text |
| `white` on `primary` / `primary-dark` / `error` | 5.32 / 8.24 / 5.16 | ✅ body text |
| `text` on `accent` / `success` | 7.95 / 5.00 | ✅ body text |
| `success` on `background` / `surface` | 3.22 / 3.41 | ⚠️ icons and large text only (≥ 24px, or ≥ 19px bold) |
| `white` on `success`; `text` on `primary` / `error` | 3.41; 3.21 / 3.31 | ⚠️ large text only; avoid |
| `accent` as text on `background` / `surface` | 2.02 / 2.15 | ❌ never |
| `white` on `accent`; `text` on `primary-dark` | 2.15; 2.07 | ❌ never |

### Seasonal banner palette (banners only, §11)

Four heritage colors for seasonal banners, in the same `@theme static` block and contrast test.
None is green, yellow or red: a banner never reads as the flag, a button, a discount badge or an
error. Never use them for anything else.

| Token | Hex | Text on it | Ratio | From |
|---|---|---|---|---|
| `coffee` | `#4B2E20` | `white` | 12.27 | roasted *bunna* |
| `indigo` | `#2F3B6E` | `white` | 10.65 | indigo thread of *tibeb* |
| `teff` | `#EBDFC6` | `text` | 12.93 | teff flour, basket straw |
| `sky` | `#DCE7EF` | `text` | 13.59 | highland morning sky |

`teff` and `sky` are close to `background` (1.24 / 1.18): the woven edge, not the fill, marks the
banner's place, like `border` lines.

- Success messages: write the words in `text` (or `primary-dark`) next to a `success` icon.
- `border` (1.2:1) is too faint for form controls: **inputs, checkboxes and radios use a
  `text-muted` border** (5.6:1) so they stay visible in sunlight.

## 4. Consistency ("same thing, same place, every page")

Like the large marketplaces, users should learn the site once. Our look is our own; the
predictability is the lesson.
- One header on every page: wordmark, language switcher, search, cart with item count.
- One product card everywhere: photo → name → unit/size → **price** → "Add" button. Same order,
  same sizes, same positions, on home, category, search and "buy again".
- Price always in the same place and style. Cart total always visible on cart and checkout.
- One button style per role: `primary` filled with white text = main action (one per screen,
  `primary-dark` when pressed); `primary` outline = secondary; `primary` text link = tertiary.
  Never two filled buttons side by side.
- Same spacing scale (4px base: 4, 8, 12, 16, 24, 32), same radius (8px cards, 8px buttons,
  full for chips), one subtle shadow for raised elements only.

## 5. Layout and touch

- Mobile first: layouts must work from **360px** wide (smaller Android phones). The standard check
  size is **390×844** (Playwright tests and Playwright MCP checks). No horizontal scrolling.
- **Touch targets ≥ 48×48px** with ≥ 8px between them. Quantity steppers use large − / + buttons.
- Main action sits in a sticky bottom bar on product, cart and checkout pages (thumb reach).
- Icons always have a visible text label for actions. Never rely on color alone.
- Forms: one column, large inputs, labels above fields, numeric keyboard for phone numbers,
  Ethiopian phone format hint (`09… / 07…`). Ask for the minimum.
- Addresses in Jimma: neighborhood (kebele) + a nearby landmark + phone number. Don't assume
  street names or house numbers.

## 6. Languages and scripts

- **Default language: English** (client decision), for search engines and anything without a
  choice. The bare home address is the language gate (§10): a first visitor chooses, a returning
  one goes straight to their language; the phone's language setting is not used. Addresses with a
  language (/am/…, /om/…, /en/…) open in that language and never show the gate. Links inside the
  site keep the language the shopper chose.
- **Layouts must tolerate text length changes.** Afaan Oromoo labels are often 30–50% longer than
  English; Amharic is often shorter but taller. No fixed-width buttons, no single-line truncation of
  product names (allow 2 lines), no text inside images.
- Check every screen in **all three languages at 390×844** with the Playwright MCP before calling it
  done (`om` is usually the longest, `am` the tallest).
- **Translations**: all text comes from `messages/{am,om,en}.json`. An `am` or `om` string not yet
  approved by a native speaker is marked under `_review` in its file (same key path, value
  `"needs native review"`); remove the mark only after a native speaker approves it.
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
- **Dates** (default approved with Milestone 3; the client can still change it): the Ethiopian
  calendar in `am` and `om`, the Gregorian calendar in `en`, with the weekday, and "Today" or
  "Tomorrow" when it is. Delivery days and times go through `src/lib/ethiopian-clock.ts` and
  `src/i18n/delivery-text.ts`; the days and times shoppers see are Addis Ababa's.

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
| JS on first load per route | ≤ 153 KB gzipped (150 until Milestone 6; +1 KB for the error pages and +1 KB for the tour loader in Milestone 7, +1 KB for the shopping helper's Talk hook in Milestone 8, all on every route) |
| Total transfer, first view of home/category | ≤ 500 KB |
| Product thumbnail | ≤ 30 KB (AVIF/WebP, sized to the slot) |
| Largest Contentful Paint | < 2.5 s on throttled "Slow 4G", mid-range Android |
| Lighthouse mobile performance | ≥ 90 |
| Web fonts | 0 by default; any added font needs approval and subsetting |

- Measured baseline (empty page, Dec 2026): React + Next.js alone are ~132 KB gzipped JS, leaving
  ~18 KB for features. Server-render pages; ship client JS only for interactive parts (cart,
  steppers, search). Tour and voice code (§10) load only when used.
- Measured with the Milestone 1 catalog (Dec 2026): 136 KB gzipped JS on every page, ~14 KB left.
  next-intl runs on the server only (no `NextIntlClientProvider`, nothing from
  `next-intl/navigation`; ESLint blocks both): its client code would add ~10 KB to every page.
  Client Components get their translated text as props.
- Lazy-load images below the fold; always set width/height to avoid layout shift.
- No carousels that auto-advance, no autoplay video, no animation libraries, no third-party chat
  widgets or trackers without approval.
- **Minimal animation**: only short (≤ 150ms) transitions that respond to a user action
  (button press, sheet open, item added). Respect `prefers-reduced-motion`.
- Pages must still be usable if images fail to load (alt text, names and prices are text).

## 9. Accessibility floor

Visible focus ring (`primary-dark`, 2px) on every interactive element; keyboard and screen-reader
usable; form errors announced and tied to fields; content readable at 200% zoom.

## 10. Planned features (build today's pages so these can be added later)

- **Language gate** (built, Milestone 7): on a first visit to the bare address, a full-screen
  choice of three large buttons, each language written in its own script (አማርኛ, Afaan Oromoo,
  English), with the prompt in all three. The choice is remembered (cookie and local storage,
  `src/lib/locale-choice.ts`) and can be changed from the header.
- **Guided ordering tour** (built, Milestone 7): offered after the language gate, again on the
  first visit to the cart, and from Help and the footer; optional and skippable at every step.
  Steps, captions and sound files are in `content/tour.{am,om,en}.json` (review sheet:
  `npm run tour:sheet`), sounds in `public/audio/{locale}/{step id}.mp3`. Its checkout steps use an
  example checkout (`/checkout/tour`) where nothing can be sent. Its code loads only while it runs.
  It highlights the real UI in ordering order, using stable `data-tour` attributes that every page
  must keep on these elements (never rename or remove them; the list is `TOUR_TARGETS` in
  `src/lib/tour.ts`):

  | `data-tour` | Element |
  |---|---|
  | `search` | Search field |
  | `categories` | Category tiles on the home page |
  | `add-to-cart` | "Add" button on product cards and the product page |
  | `cart` | Cart button in the header |
  | `cart-page` | Cart page content: lines, totals and the way to checkout (or the empty cart) |
  | `checkout-form` | Checkout form |
  | `delivery-zone` | Delivery-area choice on checkout (once chosen: the area, its fee and minimum order) |
  | `delivery-fee` | Delivery fee line in the totals (cart, checkout and order pages) |
  | `delivery-slot` | Delivery-time picker on checkout |
  | `contact` | Name and phone fields on checkout |
  | `address` | Address form |
  | `payment-options` | Payment method choice |
  | `track-order` | "Find your order" form (order number and phone) |
  | `order-number` | The order number on the confirmation (just placed) and order pages |
  | `order-status` | The order's status and what happened so far (order and tracking pages) |
  | `filters` | Sort and filter bar on search, category and all-products pages |
  | `delivery-promise` | "Next delivery" line under the header's search field |

  Tour text is translated like all other text. The tour never blocks ordering and stays light
  (no tour library without approval).
- **Shopping helper (voice and text, built in Milestone 8)**: shoppers ask in `am`, `om` or `en`
  ("add 2 kg of onions"). It calls the same server functions as the UI (search, cart, delivery slot,
  checkout) as tools, shows every action on screen, and asks "Add 2 × Rice for ETB 300.00?" with
  Yes/No before any cart change or checkout; it never takes personal or payment details (those stay
  in the checkout form). The header's Talk button (mic icon, label under it like Cart, next to the
  search field; a link to search without JavaScript) opens a bottom sheet like the tour's card: captions first,
  then the spoken reply; Stop, Mute, Type instead, Contact the store. Its code loads only on that
  tap. Speech uses Gemini, which lists Amharic and English but not Afaan Oromoo: Oromoo is typed,
  with Oromoo text replies.

## 11. Seasonal banners (built)

Admin-managed holiday banners (`docs/seasonal-banners-plan.md`). Staff draft them, the owner
approves them, and the shop shows them between their start and end (Addis Ababa time).
- **Places**: `home_hero` (card under the home intro), `category_top` (card under the category
  name), `cart` (text strip under the title) and `checkout_side` (text strip above the order
  summary). Cart and checkout get text and a link only, no picture, so the total and the main
  button keep their place.
- **One banner per place**, never a carousel; nothing moves by itself (no animation at all).
- **The woven edge** (`tibeb` utility in `globals.css`, CSS only, `aria-hidden`) on the left is
  the one decorative element. No crosses, crescents or other religious symbols, no people, no
  flags, in the pictures either. System fonts, 8px radius, no shadow, no gradient wash.
- **The button** is an outline in the banner's text color (never a second filled button beside
  the page's main action), 48px tall, saying where it goes ("See holiday groceries").
- **Picture** (optional, home and category only): WebP cut to 4:3, 320 and 960 px wide, ≤ 30 KB
  at the phone width, in a fixed 112×84 px box (224 px wide on large screens), lazy, with width and
  height, so nothing shifts. Its alt text is per language; empty when it is decoration.
- **Languages**: English is required; a language without its own text shows the English text,
  marked `lang="en"`. Amharic and Oromo text shows "needs native review" in the admin until a
  native speaker ticks it.
- **Holiday delivery line**: "Order before {deadline} for delivery by {day}", read from the real
  delivery times for the shopper's area, never typed. Home, cart and checkout only (the category
  pages are fully static), and only within the 7 days checkout shows.
- **Speed**: server-rendered, no client script in the shop. Each place's banner is cached until
  its next start or end, so the pages stay static and the database is read only when something
  changes (§8).

