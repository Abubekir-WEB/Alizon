# Milestone 7 plan: language gate and guided ordering tour

Status: **plan, waiting for approval.** No LLM, no microphone, no new dependency, no schema change.

## 1. What exists today (and what it means for the plan)

- URLs always carry the language (`/am/…`, `/om/…`, `/en/…`). The bare address `/` redirects to
  `/en` (`localeDetection: false`, `src/i18n/routing.ts`; DESIGN.md §6). The gate replaces that.
- next-intl's proxy already writes a `NEXT_LOCALE` cookie on **every** page visit
  (`syncCookie`), including deep links. So that cookie can't mean "the visitor chose". The gate
  uses its own cookie, and next-intl's is turned off (`localeCookie: false`).
- The order's language is already the URL language at checkout (Milestone 6). Since the gate
  sends people to `/{chosen}`, orders get the chosen language with no change.
- The home page shows **categories only**: no product cards, so no Add button. Step 2 has to open
  a category page.
- Checkout with an empty cart shows only "your cart is empty": no area, times, address or payment.
  A first-time visitor's cart is empty, so steps 4–7 need a demo checkout (question 1).
- There is no help menu yet (question 2).
- JS budget: 151 KB per page, and the cart and checkout pages are close to it (question 3).

## 2. Routes and components

| File | Server/client | What it does |
|---|---|---|
| `src/proxy.ts` (change) | server | Bare `/`: valid `alizon_locale` cookie → redirect `/{locale}`; no cookie → show the gate. `/{locale}?welcome=1` (the gate's no-JS links) sets the cookie. Everything else as today. |
| `src/i18n/routing.ts` (change) | — | `localeCookie: false`; comment updated. |
| `src/app/(gate)/layout.tsx`, `page.tsx` (new) | server, static | The gate at `/`, as its own root layout (not under `[locale]`). Prompt in all three languages, each block with its own `lang`; three large links (`<a lang hreflang href="/am?welcome=1">`), which work without JavaScript. `<link rel="alternate" hreflang>` for am/om/en and `x-default` = `/`, so search engines see three language versions, not a dead end. A ~200-byte inline script: if localStorage has a choice but the cookie is gone, restore the cookie and go there. |
| `src/components/gate/language-gate.tsx` (new) | client, gate page only | With JavaScript, a tap saves the choice (cookie + localStorage), **plays the welcome clip inside the tap** (the tap unlocks audio), shows its caption in the chosen language, then "Show me how to order?" Yes / Skip. Yes → `/{locale}?tour=1`; Skip → `/{locale}`. |
| `src/components/tour/welcome-offer.tsx` (new) | client | Caption + Yes/Skip, shared by the gate, the no-JS arrival (`?welcome=1`) and the cart-page offer. |
| `src/components/tour/tour-loader.tsx` (new) | client, every `[locale]` page, tiny | Reads localStorage and the address (`?tour=1`, `?welcome=1`, first visit to `/cart`). Only when needed does it `import()` the engine, so pages without a tour load almost nothing extra. Gets its button labels as props from the layout (next-intl stays server-only). |
| `src/components/tour/tour-engine.tsx` (new) | client, loaded on demand | Highlight, caption bubble, buttons, audio, page changes (section 4). |
| `src/lib/locale-choice.ts` (new) | shared | Cookie and storage names, `chosenLocale({ cookie, stored })`, `gateNeeded(path, cookie)`. |
| `src/lib/tour.ts` (new) | shared | `TOUR_TARGETS` (every `data-tour` value), the step types, loading `content/tour.{locale}.json`, and the tour state machine (pure functions: start, next, back, skip, pause, resume, missing target, finish). |
| `src/app/[locale]/(shop)/checkout/tour/page.tsx` (new, if question 1 = A) | server | Demo checkout: the real checkout components with a sample basket (two real products, real areas, fees and times), all inside `inert`, so nothing can be tapped, typed or submitted, even without JavaScript. `noindex`. |
| `src/app/[locale]/layout.tsx` (change) | server | Renders `<TourLoader labels=… />`. The existing inline script also saves the choice when the header language menu is used. |
| `language-menu.tsx`, `shop-header.tsx`, `shop-footer.tsx`, `category-grid.tsx` (change) | server | Mark language links; help menu (question 2); footer link "Show me how to order" (`?tour=1`, a plain link); new `data-tour="categories"` on the category grid. |
| `messages/*.json` (change) | — | `Gate.*`, `Tour.*` (Next, Back, Skip, Mute, Unmute, Play, Resume, Finish, "Step {n} of {total}", offer question, Yes, Skip), `Help.*`, `Footer.tour`. am/om marked "needs native review". |
| `content/tour.{am,om,en}.json` (new) | — | Spoken and captioned tour text (section 3). |
| `public/audio/{am,om,en}/*.mp3` (new) | — | Silent placeholders (section 5). |
| `scripts/tour-review-sheet.mts` (new), `docs/tour-review.md` (generated) | — | `npm run tour:sheet` writes the review table for native speakers. |
| DESIGN.md §6 and §10, CLAUDE.md | — | Gate replaces "bare address opens in English"; `categories` added to the data-tour list; new command. |

## 3. Content file format (`content/tour.en.json`)

```json
{
  "locale": "en",
  "welcome": {
    "caption": "Welcome to Alizon. Fresh groceries in Jimma, brought to your door.",
    "audio": "/audio/en/welcome.mp3"
  },
  "steps": [
    {
      "id": "search",
      "order": 1,
      "route": "/",
      "target": "[data-tour=\"search\"]",
      "caption": "Search for any item here, or tap a category below.",
      "audio": "/audio/en/search.mp3"
    },
    {
      "id": "add-to-cart",
      "order": 2,
      "route": { "follow": "[data-tour=\"categories\"] a" },
      "target": "[data-tour=\"add-to-cart\"]",
      "caption": "Tap Add to put an item in your cart.",
      "audio": "/audio/en/add-to-cart.mp3",
      "actionHint": "In the tour nothing is added. Tap Next."
    }
  ],
  "finish": { "caption": "You're ready to order.", "audio": "/audio/en/finish.mp3" }
}
```

- `route` is a path without the language (`"/"`, `"/orders"`), or `{ "follow": selector }`: open the
  first matching link on the current page (step 2 opens the first category, whatever the catalog holds).
- am/om entries carry `"review": "needs native review"` on each step, on `welcome` and on `finish`;
  only a native speaker's approval removes it.
- A unit test checks that the three files have the same ids, order, routes, targets and audio names,
  that no caption is empty, that every `target` is in `TOUR_TARGETS`, and that English captions stay
  short (about 10 seconds spoken: at most 140 characters).

### Steps (English drafts, adjusted to the real pages)

| # | id | Page | Target | Caption |
|---|---|---|---|---|
| 1 | `search` | home | `search` | Search for any item here, or tap a category below. |
| 2 | `add-to-cart` | first category | `add-to-cart` (first card) | Tap Add to put an item in your cart. *(hint: In the tour nothing is added. Tap Next.)* |
| 3 | `cart` | same page | `cart` (header) | Your cart is here. Open it to check your items and the total. |
| 4 | `delivery-zone` | demo checkout | `delivery-zone` | Choose your area. It sets the delivery fee and the smallest order. |
| 5 | `delivery-slot` | demo checkout | `delivery-slot` | Pick the day and time you want your delivery. |
| 6 | `address` | demo checkout | `address` | Give your name and phone, then your address with a landmark the rider can find. |
| 7 | `payment-options` | demo checkout | `payment-options` | Pay online with Chapa, by bank transfer, or in cash when it arrives. |
| 8 | `track-order` | `/orders` | `track-order` | After you order, you get an order number. Find your order here with that number and your phone. |

Step 6: the name and phone fields sit just above the address block; the highlight covers the
address block and the page scrolls so both show. Amharic and Afaan Oromoo drafts are written during
the build, all marked.

## 4. How the tour works and crosses pages

- **State** in localStorage (`alizon.tour.v1`): `{ status: running | paused | done | skipped, step, muted, cartOffered }`.
  It's written on every change, so a reload resumes at the same step and page.
- **Showing a step:** wait for the target (up to 8 s on a slow network, with "Loading…" in the
  bubble), scroll it to the middle of the screen, and draw the highlight. The highlight is one
  positioned element with a large box-shadow as the dimmed backdrop: no canvas, no SVG, no library.
  It's moved only on scroll and resize, at most once per frame, and only while the tour runs.
- **The bubble** is fixed at the bottom of the screen and holds:
  - the caption (with `lang` set);
  - "Step 3 of 8" plus dots;
  - Back, Next (Finish on the last step), Skip, Mute/Unmute and Play (hear it again).
  - All buttons are at least 48 px. The bubble is `role="dialog"` (non-modal) with a heading; focus
    moves to it on each step, the caption is read out (`aria-live="polite"`) and Esc pauses.
- **Changing pages:** if the next step's route differs from the current page, the engine saves the
  state and uses Next's client-side navigation (`next/navigation`, not next-intl's). The layout and
  the engine stay mounted, so the tour carries on and audio keeps its permission.
- **Taps:**
  - A tap on the highlighted element is caught before the page sees it and shows the action hint.
    Nothing is added, chosen or submitted.
  - A tap anywhere else pauses the tour: the highlight goes and a small "Resume tour" button stays.
- **Missing element** (empty catalog, no delivery times, page error): the bubble shows the caption
  without a highlight, plus "This part isn't on the page right now." Next still works. Any error
  inside the engine ends the tour quietly and never breaks the page (try/catch plus an error
  boundary around the engine).
- **Demo mode:** the tour never adds to the cart, never chooses an area, never posts a form. The
  demo checkout page is `inert`, and an e2e test checks that the tour creates no order and sends no
  POST requests.
- **Replay:**
  - Help menu and footer: "Show me how to order", a plain link to `/{locale}?tour=1` that restarts
    from step 1.
  - The cart page offers the tour once (`cartOffered`), and not to someone who already finished it.
- **Reduced motion:** with `prefers-reduced-motion`, no smooth scrolling and no highlight animation.

## 5. Audio

- **Names:** `public/audio/{locale}/{id}.mp3`. The ids are `welcome`, the 8 step ids and `finish`:
  10 files per language, 30 in all. Real recordings replace the files under the same names.
- **Placeholders:** silent half-second MP3s (about 1 KB each), written once by a few lines of Node
  that emit silent MP3 frames. No encoder and no dependency.
- **Playback:** one audio element, reused. It plays only after a tap:
  - on the gate, the language tap (welcome);
  - Yes;
  - Next/Back/Play;
  - the first step after a page change, using the permission of the tap that caused it.

  No sound ever starts on page load. If `play()` is refused (iOS after a full page load) or the file
  is missing or fails, the caption stays, the Play button stays, and nothing is logged as an error.
- **Preload:** only the next step's file (`preload="auto"` on one spare element).
- **Mute** is remembered (`muted` in the tour state). Captions always show.

## 6. Voice-readiness (Milestone 8)

- **One place for each piece:**
  - the language choice in `src/lib/locale-choice.ts`;
  - the step list and targets in `src/lib/tour.ts` plus `content/tour.*.json`;
  - `TOUR_TARGETS` as the list of every `data-tour` value.
- **Test:** an e2e test checks that each target in `TOUR_TARGETS` exists on its page.

## 7. Tests

**Unit (Vitest)**
- `locale-choice`: cookie beats storage, storage restores a lost cookie, invalid values ignored,
  `gateNeeded` false for any path with a locale and for a valid cookie.
- `tour` state machine: next/back at both ends, skip, pause/resume, finish, a missing target moves
  on, resume after reload (state round-trips through storage, bad or old JSON is ignored), and the
  cart offer at most once, not after finishing.
- Content files: same structure in am/om/en, targets known, captions short, am/om marked.
- Audio helper (fake `Audio`): no `play()` without a tap, mute respected, a refused or failing play
  falls back to captions without throwing, and only the next file is preloaded.

**End-to-end (Playwright, 390x844), in each of am, om and en**
- First visit to `/` shows the gate with all three prompts and correct `lang`.
- Choose a language: the welcome caption shows and audio plays only after the tap (checked through
  `HTMLMediaElement.prototype.play` calls: none before the tap).
- Start the tour and go through all 8 steps across home, category, demo checkout and `/orders`.
  Tapping the highlighted Add adds nothing; Back works.
- Finish. Then Replay from the footer, Skip at step 2, reload mid-tour and resume.
- No order or cart change during the tour: no POST requests, cart cookie unchanged, no order rows.
- A returning visitor (cookie) at `/` goes straight to their language.
- Deep links `/om/products/…` and a tracking link `/am/t/…` never show the gate.
- Without JavaScript, the gate links still work and remember the choice.
- Missing audio (requests blocked): captions only, no page errors.
- Tour on an empty catalog page: the "isn't on the page" text, no crash.
- Existing tests that open `/` and expect `/en` get the cookie set first.
- The budget test covers `/` (gate) too.

## 8. Risks

- **JS budget.** The loader must be on every page. I'll keep it to a few hundred bytes and put the
  engine in a chunk loaded only during the tour, but the cart and checkout pages already sit just
  under 151 KB.
- **iOS audio** after a full page load (gate → shop) needs a tap: there the first step shows its
  caption with Play. Android Chrome, most of our users, keeps the permission from the tap.
- **`/` changes for everyone without the cookie**, including search engines and old bookmarks. The
  gate is indexable with hreflang alternates, so SEO should hold, but rankings may move for a while.
- **Telegram's in-app browser** may clear storage. Then the visitor sees the gate again on `/` only,
  and deep links still work.
- **Demo checkout** needs at least one product, one area and delivery times. If any is missing, the
  steps show captions without a highlight.
- **am/om text** is my draft until native review, and so are the recordings' scripts.

## 9. Questions

1. **Checkout steps with an empty cart.** A: a demo checkout page with a sample basket where
   nothing can be tapped or sent (recommended: every first-time visitor sees all 8 steps highlighted).
   B: real pages only; with an empty cart, steps 4–7 show captions without a highlight.
2. **Help menu.** There is none. Add a "?" Help button in the header (48 px, a `<details>` menu,
   no JavaScript) with "Show me how to order" and "Find your order"? (recommended) Or only the footer link?
3. **JS budget.** If the loader pushes the cart or checkout page over 151 KB, may I raise it to
   152 KB, or should I stop and ask first?
4. **Placeholders.** Silent MP3s under the final names (recommended), or no files (captions only,
   and the server answers 404 for each step)?
5. **Gate page language.** The page is in three languages; I'd set `<html lang="en">` with each
   block and button marked `lang="am"`/`"om"`/`"en"`. OK?
