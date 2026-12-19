# Stitch home and shell: step 1 inventory (18 Dec 2026)

Read only; no app code changed. Sources: `alizon_home_inspiration_match` (phone, 390 px, en; am/om
text inside its script), `alizon_desktop_home` (+ `_amharic`, `_afaan_oromoo`: same structure, Amharic
adds `leading-relaxed` to the wordmark, delivery line, Track order and cart label, and narrows search to
440 px), `alizon_part_4_small_components` (toasts, skeletons). The export has **no screenshots** of these
screens (see `stitch-design-plan.md` Q20).

## 0. Blocker: the foundation is not in the code

The brief says the tokens, fonts and icons are done and committed. They are not: the last commit is
`3acafda` (seasonal banners), `src/app/globals.css` still has the old palette (`--color-primary:
#1f7a4d`), there is no `src/app/fonts.ts`, and `src/components/ui/icons.tsx` still has the 16 old stroked
icons. Only the plan exists (`docs/stitch-design-plan.md`, untracked), and its questions Q1–Q20 are
unanswered. Steps 2–6 need the tokens, so the foundation comes first, after the answers below.

## 1. Sections in order

### Phone (390 px)
| # | Section | Stitch contents |
|---|---|---|
| H | Header, sticky | Wordmark "Alizon" (text only); 3 language buttons inline (36 px high, current one filled primary); cart icon button 44 px with a count badge; full-width search pill 44 px under it. No delivery line, no Help, no Talk. |
| 1 | Hero | Photo, dark gradient over it; chip with truck icon + "Next delivery: today 3–5 PM"; "Bole · Change area" button; h1 "Fresh groceries, delivered today."; one sentence; 3-slide carousel (dots, 32 px prev/next buttons; slides: groceries, teff, coffee); full-width "Start shopping" pill (44 px) that jumps to Best sellers. |
| 2 | Shop by category | h2; one row of chips that scrolls sideways (40 px high; first one filled primary, the rest outlined). They are buttons that "select" in place, not links. |
| 3 | Buy again | h2; sideways shelf of 172 px cards: badge, icon placeholder 80 px tall, 5 stars "(5.0)", name (2 lines), price + crossed-out old price, Add 40 px (or stepper). |
| 4 | Best sellers | h2; 2-column grid of 6 cards: badge ("Save 15%", "Fresh", "Popular"), 4:3 picture, stars, name (2 lines), size, price + old price, "ADD TO CART" outlined pill 44 px with cart icon; after adding, a filled stepper − qty + (36 px buttons). |
| 5 | Delivery, payment, support | One bordered box, 3 rows with icons: delivery areas (names), payment options, contact (phone · hours). |
| F | Footer | Divider; links About Alizon, Delivery areas, Help, Privacy; 3 language buttons. |
| B | Cart bar, fixed bottom | "1 item" + total "420 ETB"; Checkout pill 44 px. A dark toast above it on tap ("Ready for checkout" / "Checkout: 2 items · 840 ETB"). |

### Desktop (1200 px content)
| # | Section | Stitch contents |
|---|---|---|
| H | Header, sticky | Round leaf icon + wordmark; search pill (max 460 px); delivery block "Bole, Addis Ababa / Next: today 3–5 PM"; language `<select>`; "Track order" link; cart button "4 · ETB 405" (count and total). Second row: category bar ("All categories" chip + 6 category links). |
| 1 | Hero | Photo, gradient left to right, min 320 px high; delivery chip + area `<select>`; h1 (display size); sentence; "Shop fresh produce" button in **accent** (yellow) 48 px. No carousel. |
| 2 | Shop by category | 6 tiles in one row: round 64 px photo + name. Links. |
| 3 | Buy again | h2 + "See all →"; 4 cards in a row. |
| 4 | Best sellers | 4 cards in a row (8 in the file). |
| 5 | Seasonal harvest (desktop only) | Green panel: tag "Seasonal harvest", h2, sentence, "Explore spices & coffee" button, photo. |
| 6 | Why shop with Alizon | 3 cards in a row: delivery, payment, store support. |
| F | Footer | 4 px primary stripe; 4 columns: brand + tagline; Shop (category, cart, track order); Contact & Payment (phone, hours, methods); Language (one link to the language page). |

The **desktop card** differs from the phone card: no badge, no stars, photo 160 px high, price in
primary green, a small "+ Add" button (40 px, light green), no stepper shown.

## 2. Components and states found in the export

| Component | States drawn |
|---|---|
| Button, filled primary (pill) | default, hover (primary-container), active (scale 0.97/0.98), focus ring 2 px (primary; accent on the hero) |
| Button, outlined primary (card Add) | default, hover (fills primary) |
| Button, light green (desktop Add, "All categories") | default, hover (primary) |
| Button, accent (desktop hero) | default, hover (tertiary-container) |
| Icon button (cart, carousel) | default, hover |
| Quantity stepper | shown when qty > 0; 0–20 limits in the mock |
| Category chip | selected, unselected, hover, active |
| Category tile (desktop) | default, hover (border primary), focus ring |
| Product card | default, hover (border primary, desktop) |
| Badge | error (Save %), tertiary (Fresh/Popular), primary (Popular) |
| Section heading | h2 headline-md (phone) / headline-lg (desktop); "See all" link variant |
| Toast | success with Undo, error with Undo, info with Undo (components sheet) |
| Skeletons | product grid card, product detail, cart row (pulse animation) |
| **Not drawn** | disabled; loading button; out-of-stock card; empty sections; error fallbacks; tablet (768 px) |

## 3. What exists in our code and what is new

| Part | Ours today | Stitch | Status |
|---|---|---|---|
| Header | `ShopHeader`: wordmark, language menu (dropdown of links), Help menu (tour), cart link (icon + label, count from the cart cookie in the browser), search + Talk, delivery line (area cookie, Ethiopian clock, rendered per request), skip link | see §1 | **Restyle.** Keep Help, Talk, skip link, `data-tour` targets (Q4). |
| Language switcher | links (work without JavaScript), in a menu | phone: 3 inline buttons; desktop: `<select>` | **Restyle as links.** A `<select>` needs JavaScript to change page. |
| Category bar (desktop) | none | 6 links | **New**, from existing category data. |
| Delivery promise | `DeliveryLine` under search | chip in the hero (phone), header block (desktop) | **Move/restyle**; text stays ours. |
| "Change area" | none outside checkout (area chosen at checkout) | button / select | **Not supported** → Milestone 8.6 list. |
| Hero | seasonal banner `home_hero` (admin-approved, one at a time, no carousel by rule) + plain h1 and intro text | photo, carousel, CTA | **Question 5.** |
| Categories | `CategoryGrid`: 2-col tiles with product count, `data-tour="categories"` | phone chips / desktop photo tiles | **Restyle.** No category photos: the column exists but the admin cannot set it. |
| Buy again | `BuyAgainShelf` (order cookies, saved phone with "Forget" form, empty → hidden) | shelf / 4-col row, "See all" | **Restyle**; keep the phone line and Forget form (not in Stitch). |
| Best sellers | 8 products, "See all best sellers" link | 6 (phone) / 4–8 (desktop) | **Restyle.** |
| Product card | photo square, name, size, price + old price, "Save ETB x" on photo, Add (adds 1, "Added to cart" under it), out-of-stock text, row-aligned grid | §1 | **Restyle + new stepper.** |
| Quantity stepper on cards | only on the cart page (`CartLineControls`) | on cards after adding | **New** UI on existing cart actions; needs JavaScript (Add keeps working without). |
| Ratings (stars) | no data | on every phone card | **Not supported** → Milestone 8.6 list. |
| "Fresh", "Popular" badges | no data | on cards | **Not supported** → Milestone 8.6 list. |
| "Save 15%" badge | "Save ETB 25.00" (amount) | percent | **Question 7.** |
| Delivery/payment/support | none on home; contact phone and Telegram exist in shop settings; delivery areas and enabled payment methods exist | box / 3 cards | **New**, real data only; no hours stored → hours left out. |
| Seasonal harvest panel | none (banners cover seasonal content) | desktop panel | **Question 6.** |
| Footer | Find my order, Tour, Saved lists, Privacy | §1 | **Restyle**; keep our four links (Q8). |
| Cart bar | none | fixed bottom bar with total | **New; Question 3** (total). |
| Toasts | Add shows "Added to cart" text under the button; cart page has Undo row | toasts with Undo | Not needed for home; keep ours. |
| Skeletons | `skeletons.tsx` | pulse blocks | **Restyle.** |

## 4. Differences from the current app (look)

Everything visual changes: palette (cream → white, green `#1f7a4d` → `#116B3E`), system font → Alata /
Instrument Sans / Spline Sans Mono, stroked icons → Material Symbols, square card photos → 4:3, pill
buttons, 2-row desktop header with category bar, content width 5xl (1024 px) → 1200 px, and these
sizes below our 48 px rule: language buttons 36, chips 40, carousel arrows 32, stepper buttons 36,
desktop Add 40, category links 36.

## 5. Questions for you

1. **Foundation first.** May I build the foundation (tokens, fonts, icons) as step 0, once you answer
   `stitch-design-plan.md` §5? The ones this page needs: Q3 contrast fix, Q5 breakpoint, Q6 price
   format, Q10 sample content, Q11 photos, Q15/Q16 Ethiopic fonts, Q20 rendering Stitch for comparison.
   I'm taking your **44 px** minimum as the answer to Q2 (Stitch's 32–40 px controls grow to 44 px).
2. **Tablet (768 px).** Stitch has only 390 and 1200 px layouts. Which does 768 px get: the phone
   layout (wider, 3-column grid?) or the desktop layout? From which width does the desktop header with
   the category bar start? (Q5)
3. **Cart bar total.** Our cart cookie holds only product numbers and counts, not prices, so the
   browser can't show a total without asking the server. Options: (a) count + Checkout, no total
   (no extra work, no business logic touched); (b) total fetched from the server after each change
   (one request, more JavaScript); (c) the bar rendered on the server per request (home page stops
   being static HTML, slower first paint). I recommend (a). Same question for the desktop header's
   "4 · ETB 405".
4. **Help and Talk** (Q4): Stitch's header has neither. Phone proposal: a row under search
   with Talk beside the search pill (as today) and Help in the footer only; or keep them in the header row.
5. **Hero.** (a) Our seasonal banner in the Stitch hero frame when one is live, and otherwise a
   static Stitch hero with one photo (needs Q11) and no carousel; (b) the 3-slide carousel as drawn
   (new copy for 3 slides, needs 3 photos; DESIGN.md §11 forbids autoplay, a manual one is allowed);
   (c) no photo hero, only heading + delivery chip + CTA. Which?
6. **Seasonal harvest panel** (desktop): show our `home_hero`/seasonal banner there, or leave it out?
7. **Save badge**: percent ("Save 15%", needs a rounding rule) or our amount ("Save ETB 25.00")?
8. **Footer links**: Stitch has About Alizon (no page), Delivery areas, Help, Privacy. Keep our Find
   my order / Tour / Saved lists / Privacy in the Stitch style, add Delivery areas (jump to the
   home box)? Skip About until there is a page?
9. **Phone category chips**: as links to each category page (Stitch's are in-page "select" buttons
   with nothing to filter on home)? Selected style for none of them on home?
10. **Desktop "Track order"** → our `/orders` (find my order)? And "See all" on Buy again → `/orders`?
11. **Category photos on desktop tiles**: no data. Tiles with name only, or with a Material icon per
    category (needs an icon chosen per category: an admin field, i.e. a schema change)?

### Answers (18 Dec 2026)
- Q1: foundation built first (`e0c60c9` tokens, `5d5c786` fonts, `032cdbc` icons).
- Q2: 768 px gets the **phone layout** (wider, 3-column product grid); the desktop card and header
  start at **1024 px** (`lg`).
- Q3: cart bar and desktop header show the **count and Checkout only**, no total (total → 8.6 list).
- Q5: a live `home_hero` seasonal banner fills the Stitch hero frame; otherwise heading, delivery
  line and Start shopping on a plain surface: **no photo, no carousel**.
- Q7: the badge keeps our **amount** ("Save ETB 25.00") in the Stitch badge style.
- Card, 18 Dec 2026: the phone Add button reads **"Add to cart"** in sentence case (Stitch's words
  without the capitals); names **wrap fully** (Stitch's 2-line minimum, never cut); the desktop card
  shows the **Save badge and old price** like the phone card; on a card's stepper, **− at 1 removes**
  the item and Add returns (as drawn).
- Step 3, 18 Dec 2026: Q4 **Talk beside the search pill, Help's links in the footer** (desktop keeps
  "Track order" in the header); Q6 **no seasonal panel**; Q8 footer: **Find my order, Show me how to
  order, Saved lists, Privacy, Delivery areas** (jumps to the home delivery box), no About; Q9 chips
  are **links**, none selected on home; Q10 **Track order and See all → `/orders`**; Q11 tiles show
  the **name only** (no category photos).
- Shell, 18 Dec 2026: the phone header's English button says **"English"**; on phones and tablets the
  delivery promise is **only in the home hero** (desktop header: every page); the phone **cart bar on
  home only, no toast** (category and search later); **"All categories" → `/products`**.
- Home sections, 19 Dec 2026: hero heading **"Fresh groceries, delivered in Jimma."** with Stitch's
  sentence under it (no "today": the chip shows the real next delivery); the photo-less hero keeps
  Stitch's **dark** box; a live home banner **takes the box** (delivery chip on top, then the banner;
  the heading stays for screen readers, Start shopping hides); the button is **Start shopping on
  every size**, to Best sellers (green on phones and tablets, yellow from 1024 px).
- Step 5, 19 Dec 2026: on Amharic pages Stitch's body, label and title styles keep their sizes with
  **line height 1.6** (headings unchanged).

## 6. For the Milestone 8.6 list (not built, not faked)

Ratings and stars; "Fresh" / "Popular" badges; choosing the delivery area outside checkout ("Change
area"); category photos (admin upload); store opening hours; an About page; the cart total in the bar
and header if you choose (a) in question 3.
