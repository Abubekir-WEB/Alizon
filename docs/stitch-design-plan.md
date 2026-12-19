# Stitch design language: foundation plan (waiting for approval)

Source: the Google Stitch export in `design-reference/stitch/stitch_alizon_grocery_mobile_app/`
(181 `code.html` screens, 316 PNG files that are copies of 14 pictures, 1 inline picture,
`alizon_design_system.md`). The Stitch MCP connection fails to sign in, so the export is the only
source. There are no screenshots in it. Baseline screenshots of today's app are in
`design-reference/baseline/` (56 files, see §9).

Mode: **existing product integration**. Stitch decides the look; our routes, server rules, prices,
payments, voice tools, `data-tour` targets and translations decide behaviour. Nothing in this file
changes code.

## 1. What the export contains

- **One Tailwind config shared by all 181 screens** (identical in every file), Tailwind v3 from the
  CDN with the `forms` and `container-queries` plugins (container queries are never used).
- **Fonts from Google at run time**: Alata; Instrument Sans 400/500/600; Spline Sans Mono 600;
  Material Symbols Outlined (variable, `display=block`); Noto Sans Ethiopic 400–600 (25 screens) or
  400–700 (43 screens), only on Amharic and Oromo screens. No font files in the ZIP.
- **No responsive breakpoints at all** (no `sm:`/`md:`/`lg:` anywhere). Phone screens are fixed at
  `max-w-[390px]` (`min-h-[884px]`), desktop screens at `max-w-[1200px]` (`min-h-[1024px]`).
- **81 designs**; 100 more files are Amharic and Oromo copies. Some designs exist in two or three
  versions (§2, marked ⚑).
- **15 pictures**, all AI-looking stock: 10 product photos 1024×1024 (onions ×4 views, tomatoes,
  spinach, apples, garlic, potatoes, green peppers), 4 wide photos 1200×896 (vegetables on slate ×2,
  flour and grain, spices and coffee), 1 empty wooden crate. PNG, 1.1–1.5 MB each. No icons, no
  illustrations, no logo.
- **Two colors used but never defined**: `bg-light-error-container`, `text-light-on-error-container`
  (4 uses, in `part_3_500_something_went_wrong`, `part_3_inline_system_notices`,
  `part_4_small_components`). Tailwind drops them, so those elements render without that color.
- 84 links between screens point to files that are not in the export (another naming scheme).

## 2. Screen → route map

Columns: design (folder name without `alizon_`), size, language copies, our route / component.
⚑ = several versions; please name the approved one.

| Area | Stitch designs | Our route / component |
|---|---|---|
| Language gate ⚑ | `language_gate_first_visit` (phone, en); `language_gate` (am, om only) | `/` → `src/app/(gate)/page.tsx`, `components/gate/language-gate.tsx` |
| Home | `home_inspiration_match` (phone, en only); `desktop_home` (+am/om) | `/[locale]` → `(shop)/page.tsx` |
| Category / product list ⚑ | `desktop_product_list` (en); `desktop_produce_list` (am, om only); `filter_sheet_open` (phone +am/om); `empty_results` (phone +am/om); `desktop_product_list_no_results` (en), `desktop_no_results` (am, om) | `/categories/[slug]`, `/products` |
| Search, no results ⚑ | `part_2_no_search_results` (en); `search_no_results` (am, om only) | `/search` |
| Product ⚑ | `red_onions_product_detail` (en), `red_onions` (am, om); `red_onions_alt_layout_1_full_bleed_hero` (en) / `red_onions_full_bleed_hero` (am, om); `red_onions_alt_layout_2_split_buy_bar` (en) / `red_onions_split_buy_bar` (am, om); states `red_onions_added_to_cart`, `red_onions_out_of_stock` (+am/om); `desktop_red_onions_product_detail` (en) / `desktop_red_onions` (am, om) | `/products/[slug]` |
| Cart ⚑ | `cart_4_items` (en); `cart_alt_layout` (+am/om); `cart` (am, om only); `cart_below_minimum_order`, `cart_empty` (+am/om); `cart_out_of_stock_problem` (en) / `cart_problem` (am, om); `desktop_cart` (+am/om); `desktop_cart_empty` (en) / `desktop_empty_cart` (am, om) | `/cart`, `components/cart/*` |
| Checkout ⚑ | `checkout_1._delivery`, `checkout_2._time_slot`, `checkout_3._payment`, `checkout_bank_transfer`, `checkout_payment_failed`, `checkout_payment_pending`, `checkout_slot_full`, `checkout_validation_errors` (all +am/om); `desktop_checkout_time_slot`, `desktop_checkout_payment` (en) / `desktop_checkout_2._time_slot`, `desktop_checkout_3._payment` (am, om); `part_3_delivery_not_available` (+am/om) | `/checkout`, `components/checkout/*` |
| Order and tracking ⚑ | `order_confirmed`, `order_preparing`, `order_tracking`, `order_delivered`, `order_not_found`, `payment_failed_cancelled` (+am/om); `out_for_delivery` (en) / `order_out_for_delivery` (am, om); `bank_transfer_pending` (en) / `order_bank_transfer_pending` (am, om); `desktop_order_tracking` (+am/om) | `/orders`, `/orders/[number]`, `/t/[token]`, `/orders/link/[reason]`, `components/orders/*` |
| Buy again, empty | `part_2_no_past_orders` (en) / `orders_no_past_orders` (am, om) | home "Buy again", `/orders` past orders |
| Guided tour ⚑ | `guided_tour_demo_1_of_5`, `guided_tour_final_5_of_5` (en); `guided_tour`, `guided_tour_complete` (am, om) | `components/tour/*`, `/checkout/tour` |
| Shopping helper | `voice_guide_idle`, `_listening`, `_thinking`, `_speaking`, `_results_confirm`, `_didn_t_understand`, `_mic_denied`, `_no_connection`, `_unavailable_today` (all +am/om) | `components/voice/voice-widget.tsx` |
| Seasonal banners | `part_1_seasonal_banners_mobile`, `part_1_seasonal_banners_desktop` (+am/om) | `components/shop/shop-banner.tsx`, `seasonal-banner.tsx` |
| Errors ⚑ | `part_3_404_page_not_found` (+am/om); `part_3_500_something_went_wrong` (en) / `part_3_something_went_wrong_500` (am, om) | `[locale]/not-found.tsx`, `[locale]/error.tsx`, `global-error.tsx` |
| Notices ⚑ | `part_3_inline_system_notices` (en) / `part_3_inline_system_error_notices` (am, om) | `components/admin/notice`, form errors, `lists/notice` |
| No route today | `part_3_maintenance`, `part_3_store_closed` (+am/om) | — (see Q9) |
| Shared parts | `part_4_small_components` (+am/om) | `components/ui/*` |
| **Not designed** | — | all 25 admin pages; saved lists (`/lists`, `/lists/[id]`, `/lists/add`); privacy; past orders with orders; phone category list with products (only behind the filter sheet); header Help and Talk buttons (Q4) |

## 3. Tokens (exact values from the export)

### Colors (`light-` prefix dropped; the export has no dark values)

| Token | Value | Uses | Token | Value | Uses |
|---|---|---|---|---|---|
| primary | `#116B3E` | 1,354 text, 550 bg, 431 border | surface-container-lowest | `#FFFFFF` | 1,003 bg |
| on-primary | `#FFFFFF` | 422 | surface-container-low | `#F8F9FA` | 1,013 bg |
| primary-container | `#0B522F` | 181 bg (hover/pressed) | surface-container | `#F3F4F6` | 256 bg |
| on-primary-container | `#FFFFFF` | — | surface-container-high | `#E5E7EB` | 9 bg |
| secondary | `#374151` | — | surface-container-highest | `#D1D5DB` | 39 bg |
| on-secondary | `#FFFFFF` | — | surface, background | `#FFFFFF` | page |
| secondary-container | `#E8F5EE` | 441 bg (+/40 /60 /70) | on-surface, on-background | `#111827` | 2,437 text |
| on-secondary-container | `#0B522F` | 258 text | surface-variant | `#E5E7EB` | — |
| tertiary | `#B45309` | 21 text | on-surface-variant | `#4B5563` | 1,523 text |
| on-tertiary | `#FFFFFF` | — | outline | `#6B7280` | not used in screens |
| tertiary-container | `#FEF3C7` | 99 bg | outline-variant | `#E5E7EB` | 1,842 borders, dividers |
| on-tertiary-container | `#451A03` | 123 text | inverse-surface | `#1F2937` | photo overlays (/35–/90) |
| error | `#BA1A1A` | 65 text, 24 bg, error/10 | inverse-on-surface | `#F9FAFB` | 5 |
| on-error | `#FFFFFF` | 24 | accent | `#F5C428` | 16 bg, accent/25 |
| error-container | **undefined** | 4 (Q12) | on-accent | `#111827` | 27 |

Not used anywhere: `secondary`, `on-secondary`, `on-tertiary`, `surface-variant`, `outline` (the
design-system file lists them).

### Typography

| Token | Font | Size / line height | Letter spacing | Weight | Uses |
|---|---|---|---|---|---|
| display-lg | Alata | 36 / 44 px | −0.25 px | 400 | 12 (desktop) |
| display-lg-mobile | Alata | 28 / 34 px | −0.2 px | 400 | 52 |
| headline-lg | Alata | 24 / 30 px | −0.1 px | 400 | 100 |
| headline-md | Alata | 20 / 26 px | 0 | 400 | 345 |
| title-md | Instrument Sans | 16 / 22 px | 0 | 600 | 213 |
| title-sm | Instrument Sans | 14 / 20 px | 0 | 600 | 524 |
| body-lg | Instrument Sans | 16 / 24 px | 0 | 400 | 9 |
| body-md | Instrument Sans | 14 / 20 px | 0 | 400 | 362 |
| body-sm | Instrument Sans | 12 / 16 px | 0.1 px | 400 | 908 |
| label-lg | Instrument Sans | 14 / 20 px | 0.1 px | 600 | 333 |
| label-md | Instrument Sans | 12 / 16 px | 0.2 px | 500 | 612 |
| label-sm | Instrument Sans | 12 / 14 px | 0.2 px | 500 | 742 |
| mono-price | Spline Sans Mono | 15 / 20 px | −0.2 px | 600 | 511, always `tabular-nums` |

Families: `display`, `headline` = Alata; `title`, `body`, `label` = Instrument Sans; `mono` = Spline
Sans Mono. Overrides seen: `leading-relaxed` (1.625, 1,268 uses, on body text), `font-semibold`
(73), `font-medium` (13), `tracking-tight` (52, on display text), `leading-snug` (20). Amharic and
Oromo screens set `body { font-family: 'Noto Sans Ethiopic', 'Instrument Sans', sans-serif;
line-height: 1.6 }`. Body text is 14 px (body-md); there is no 16 px body default.

### Spacing, radius, shadow, layout, motion

| Group | Values |
|---|---|
| Spacing tokens | gutter-xs 4 px (2,239), gutter-sm 8 (2,327), gutter-md 12 (1,806), gutter-lg 16 (380), gutter-xl 24 (290), section 32 (79), page-margin 16 (381) |
| Other spacing used | Tailwind steps 0.5, 1, 1.5, 2, 3, 4, 6, 7, 8, 10, 12, 20, 24, 28, 32 (offsets and small nudges, mostly icon alignment) |
| Radius | sm 6 px (390), DEFAULT 10 px (39), md 12 px (820), lg 16 px (54), xl 24 px (`rounded-t-xl` sheets), full (1,790: buttons, chips, icon buttons) |
| Shadow | Tailwind v3 defaults: sm `0 1px 2px 0 rgb(0 0 0/.05)` (104), md (9), lg (3) |
| Borders | 1 px `outline-variant` (most), 2 px (114: selected cards), `primary` for selected/focused |
| Focus | buttons `focus-visible:ring-2 ring-primary`; inputs `focus:border-primary focus:ring-0` |
| Containers | phone `max-w-[390px]`; desktop `max-w-[1200px]`, 12-column grid (`col-span-8` + `col-span-4` sticky aside at `top-24`); text blocks `max-w-xs`, 280–640 px |
| Breakpoints | none (Q5) |
| Heights | buttons and controls `min-h` 36 / 40 / 44 / 48 / 56 px; icon buttons 28 / 32 / 36 / 40 / 44 px (Q2) |
| Images | thumbnails 40 px, card images `h-24` (96 px) and `h-40`, product page square, desktop hero 420 px tall |
| Motion | `state-change` 120 ms ease-out (colors, 332); `surface-enter` 200 ms `cubic-bezier(0.2,0,0,1)` (sheets); `active:scale-[0.97]`/`[0.98]`; `animate-pulse` (48: skeletons, listening) (Q13) |
| Z-index | header 30, bars and sheets 40 |

### Icons

Material Symbols **Outlined**, weight 400, grade 0, optical size 24 (defaults; the link loads only the
weight and fill axes). Fill 0 everywhere except `check_circle` (fill 1, 9 uses). Sizes in px: 14,
16, 18, 20 (most), 22, 24, 26, 28, 32, 34, 36, 38, 40, 42. 77 icons used:

`account_balance add add_shopping_cart apps arrow_back arrow_downward arrow_forward bakery_dining
bedtime bookmark build_circle call check check_circle chevron_left chevron_right close cloud_off
coffee content_copy credit_card delete delete_outline edit_note eco error event event_busy expand_more
explore_off grain graphic_eq headset_mic help home hourglass_top info inventory_2 keyboard local_shipping
location_off location_on menu_book mic mic_off more_horiz my_location notifications notifications_active
notifications_off nutrition payments play_arrow priority_high receipt_long refresh remove replay
schedule search search_off sell shopping_bag shopping_basket shopping_cart star storefront support_agent
sync task_alt trending_up tune two_wheeler verified_user volume_up warning wifi_off`

### Component styles (most common class sets)

| Component | Stitch styling |
|---|---|
| Header | sticky, z-30, white, 1 px bottom border `outline-variant`, `px-page-margin py-gutter-sm` |
| Primary button | full width, `min-h-[48px]`, `rounded-full`, `bg-primary` → hover `primary-container`, white text, gap 8, 120 ms color transition |
| Secondary button | same shape, white with 1 px `outline-variant` border, `on-surface` text, hover `surface-container-low` |
| Tonal chip button | `min-h-[40px]` or `[36px]`, `rounded-full`, `bg-secondary-container`, `text-primary`, hover fills primary with white text |
| Icon button | 44 × 44 round, `surface-container-low`, 1 px border; small 32 / 28 px round ones inside steppers |
| Text link | `text-primary underline` or `hover:underline`, min height 44 |
| Category tab | `min-h-[40px] px-gutter-md rounded-sm`, `surface-container-low`, 1 px border, label-md, press `scale-[0.97]` |
| Card | `rounded-md` (12 px), white, 1 px `outline-variant`, padding 8 or 12, hover border `primary` |
| Panel / section | `rounded-md`, `surface-container-low` or `secondary-container/70`, 1 px border, padding 12 |
| Input | `min-h-[44px] rounded-md bg-surface-container-low` 1 px `outline-variant`, `px-gutter-md`, body-md, focus border primary; codes in `font-mono` |
| Select | `rounded-sm` or `rounded-full`, `surface-container-low`, 36–44 px |
| Checkbox / radio | Tailwind forms plugin: `rounded border-outline-variant text-primary focus:ring-primary` (Q14) |
| Disclosure | `<details>` in a `rounded-md` panel, chevron turns 180° when open |
| Stepper | − / + round buttons 28–32 px, `secondary-container`, quantity between |
| Badges | `rounded-full` or `rounded-sm`, label-sm; stock `secondary-container`; warnings `tertiary-container`; discount `accent` |
| Bottom bar | fixed, z-40, white, top border, total in mono-price + primary button |
| Sheet | `rounded-t-xl`, white, overlay `inverse-surface/60`, 200 ms enter |
| Footer | `surface-container-low`, top border, `mt-section` |
| Lists | `flex items-start gap-gutter-md` rows, `divide-y divide-outline-variant` |

## 4. Contrast (WCAG 2.2 AA), every text/background pair in the screens

Computed from the class pairs in all 181 files (text color on the nearest background, see-through
backgrounds blended).

| Pair | Ratio | Result |
|---|---|---|
| on-surface on white / surface-container-low / -container | 17.74 / 16.83 / 16.12 | pass |
| on-surface-variant on white / low / container / secondary-container | 7.56 / 7.17 / 6.87 / 6.74 | pass |
| **white on primary** | **6.57** | pass |
| primary on white / low / secondary-container | 6.57 / 6.23 / 5.86 | pass |
| white on primary-container (hover) | 9.28 | pass |
| on-secondary-container on secondary-container | 8.28 | pass |
| on-tertiary-container on tertiary-container | 13.45 | pass |
| tertiary on tertiary-container / white | 4.51 / 5.02 | pass (4.51 is the narrowest) |
| error on white / error/10 / low | 6.46 / 5.45 / 6.13 | pass |
| white on error | 6.46 | pass |
| on-accent on accent / accent/25 | 10.82 / 15.58 | pass |
| white or inverse-on-surface on inverse-surface | 14.68 / 14.05 | pass |
| **outline-variant (empty rating stars) on surface-container-low** | **1.17** | **fail** (graphics need 3:1) |
| **Input, checkbox and select borders**: outline-variant on low / white | **1.17 / 1.24** | **fail** (form-control borders need 3:1) |
| Card and divider lines (same color) | 1.17–1.24 | allowed: decorative |
| Text on photos (desktop hero): white over `inverse-surface` gradient 90% → 35% | depends on photo | check on the rendered page |

Smallest fix proposed (your approval needed, no new color): form-control borders use Stitch's own
`outline` `#6B7280` (4.84 on white, 4.59 on `#F8F9FA`); cards and dividers stay `outline-variant`.
The rating stars go away if Q7 drops the rating.

## 5. Conflicts and questions (I have not resolved any of these)

1. **Old rules replaced.** You approved the Stitch palette and fonts. That replaces DESIGN.md §3
   (palette, cream background, contrast table), the "no web fonts" rule (§6, §8) and the seasonal
   banner palette `coffee/indigo/teff/sky` and woven edge (§11). Should the seasonal banners switch
   to the Stitch banner screens (`part_1_seasonal_banners_*`, accent/tertiary tints and photos), or
   keep the banner palette built in steps 1–4?
2. **Touch targets.** DESIGN.md §5: ≥ 48 × 48 px. Stitch uses 28 and 32 px stepper buttons, 36 and 40
   px chips, selects and tabs, and 44 px icon buttons. Keep Stitch sizes (WCAG 2.2 AA minimum is 24
   px, so they pass AA), or keep our 48 px rule (a visible deviation)?
3. **Contrast fix** in §4 for form-control borders: approve `outline` `#6B7280`?
4. **Header.** Stitch phone header: wordmark, three language buttons inline (አማርኛ / Afaan Oromoo /
   EN), cart, search icon; desktop adds a delivery line "Bole, Addis Ababa · Next: today 3–5 PM",
   "Track order", cart with total and a category bar. It has **no Help (tour) and no Talk (shopping
   helper) buttons** and on the phone no search field. Our header must keep `data-tour` targets
   `search`, `cart`, `delivery-promise` and the Talk start button. Where do Help and Talk go?
5. **Breakpoint.** Stitch has separate 390 px and 1200 px layouts and no breakpoint. At what width
   should the desktop layout start (for example 1024 px)? Tablets in between?
6. **Prices.** Stitch shows `120 ETB`, `ETB 405`, `ETB 95 / kg`. Our client rule is `ETB 1,250.00`
   everywhere (one formatter). I propose keeping our format, in Spline Sans Mono. Agree?
7. **Features shown in Stitch that we do not have** (build later, or drop from the design?):
   - order feedback with 1–5 stars (`order_delivered`);
   - "Notify me" and "Expected restock: Tomorrow morning" on out-of-stock products;
   - pack weight choice 1 / 2 / 5 kg on one product page (`weight-chip`); we sell each size as its own product;
   - a "Discount −ETB 20" line in the checkout totals (we only have crossed-out old prices);
   - "Frequently bought with" on the product page (we have related products);
   - "If unavailable: refund me" as a second choice (we have one checkbox, "bring something similar");
   - multi-step checkout (§ Q8); store-closed and maintenance pages (Q9);
   - desktop header cart total and category bar.
8. **Checkout.** Stitch splits checkout into 3 steps (delivery → time → payment) with separate
   screens. Ours is one page that also works before JavaScript loads (plain form post, CLAUDE.md).
   Keep one page styled like the Stitch steps, or build real steps?
9. **Store closed / maintenance.** We have no such pages or switches today (only "Ordering closed"
   for delivery times). Skip them, or plan them as a feature?
10. **Sample content.** Stitch uses Addis Ababa areas (Bole, Kazanchis, Piassa, Sarbet), 12-hour
    times ("3:00 – 5:00 PM", "1:48 PM"), order numbers like `#ALZ-2026178`, a support number and
    hours. We keep our real data: Jimma areas from the database, the Ethiopian clock with part of the
    day (DESIGN.md §6), our order numbers and the contact details from shop settings. Agree?
11. **Photos.** Use the Stitch photos anywhere? They look AI-generated, their license is unknown,
    and they are 1–1.5 MB each (our limit is 30 KB per product picture). I propose: product photos
    stay what the admin uploads (or the basket placeholder); the 4 wide photos only if you confirm
    we may use them, converted to WebP through the existing image pipeline.
12. **Undefined colors** `error-container` / `on-error-container`: what values? (Material's usual
    pairing would be a light red and a dark red, but I won't invent them.)
13. **Motion.** DESIGN.md §8 allows transitions ≤ 150 ms; Stitch sheets use 200 ms. Use 200 ms?
    (Reduced-motion users get none either way.)
14. **Checkboxes and radios** rely on the Tailwind forms plugin (`@tailwindcss/forms`, a new
    dependency, about 4 KB of CSS). Add it, or reproduce the same look with our own CSS?
15. **Headings in Amharic.** Alata has no Ethiopic letters. Stitch's Amharic screens put Noto Sans
    Ethiopic first only for body text, so Amharic headings fall back to the phone's default font.
    I propose the heading stack `Alata, Noto Sans Ethiopic` on Amharic pages. Agree?
16. **Language switcher on English and Oromo pages** shows "አማርኛ". Loading Noto Sans Ethiopic
    (194 KB) for four letters is too much, so I propose the phone's own Ethiopic font there (as
    today). Agree?
17. **Admin.** No Stitch designs exist for the 25 admin pages. Give them the new tokens only (colors,
    fonts, radii), with no layout changes?
18. **Variants** marked ⚑ in §2: which one is approved for the gate, product page (standard,
    full-bleed hero, split buy bar), cart (`cart_4_items` or `cart_alt_layout`), tour, order
    "out for delivery", 500 page, notices and no-results?
19. **Missing designs** (last row of §2): keep today's layout with the new tokens, or will you send
    designs?
20. **Rendering the Stitch HTML for comparison.** To check each rebuilt page against Stitch, I need
    to open the export's HTML in a browser (it loads Tailwind and the fonts from the internet) and
    screenshot it. You asked me not to recreate screenshots; may I make these for side-by-side
    checks only, kept in `design-reference/`?

## 6. Proposed tokens (`src/app/globals.css`, `@theme static`)

Names are the Stitch names without `light-`. Today's names (`primary-dark`, `text`, `text-muted`,
`border`, `background`, `surface`, `accent`, `success`, …) are replaced everywhere in one step, and
`src/design/contrast.test.ts` checks the new pairs from §4.

```css
@theme static {
  --color-*: initial;
  --color-primary: #116b3e;
  --color-on-primary: #ffffff;
  --color-primary-container: #0b522f;
  --color-on-primary-container: #ffffff;
  --color-secondary-container: #e8f5ee;
  --color-on-secondary-container: #0b522f;
  --color-tertiary: #b45309;
  --color-tertiary-container: #fef3c7;
  --color-on-tertiary-container: #451a03;
  --color-error: #ba1a1a;
  --color-on-error: #ffffff;
  /* --color-error-container, --color-on-error-container: Q12 */
  --color-background: #ffffff;
  --color-surface: #ffffff;
  --color-surface-container-lowest: #ffffff;
  --color-surface-container-low: #f8f9fa;
  --color-surface-container: #f3f4f6;
  --color-surface-container-high: #e5e7eb;
  --color-surface-container-highest: #d1d5db;
  --color-on-surface: #111827;
  --color-on-surface-variant: #4b5563;
  --color-outline: #6b7280;
  --color-outline-variant: #e5e7eb;
  --color-inverse-surface: #1f2937;
  --color-inverse-on-surface: #f9fafb;
  --color-accent: #f5c428;
  --color-on-accent: #111827;
  --color-white: #ffffff;
  /* secondary, on-secondary, on-tertiary, surface-variant: defined by Stitch, unused; left out */

  --font-display: var(--font-alata), sans-serif;
  --font-headline: var(--font-alata), sans-serif;
  --font-title: var(--font-instrument), sans-serif;
  --font-body: var(--font-instrument), sans-serif;
  --font-label: var(--font-instrument), sans-serif;
  --font-mono: var(--font-spline-mono), monospace;

  --text-display-lg: 36px;  --text-display-lg--line-height: 44px;  --text-display-lg--letter-spacing: -0.25px;  --text-display-lg--font-weight: 400;
  --text-display-lg-mobile: 28px;  --text-display-lg-mobile--line-height: 34px;  --text-display-lg-mobile--letter-spacing: -0.2px;  --text-display-lg-mobile--font-weight: 400;
  --text-headline-lg: 24px;  --text-headline-lg--line-height: 30px;  --text-headline-lg--letter-spacing: -0.1px;  --text-headline-lg--font-weight: 400;
  --text-headline-md: 20px;  --text-headline-md--line-height: 26px;  --text-headline-md--font-weight: 400;
  --text-title-md: 16px;  --text-title-md--line-height: 22px;  --text-title-md--font-weight: 600;
  --text-title-sm: 14px;  --text-title-sm--line-height: 20px;  --text-title-sm--font-weight: 600;
  --text-body-lg: 16px;  --text-body-lg--line-height: 24px;  --text-body-lg--font-weight: 400;
  --text-body-md: 14px;  --text-body-md--line-height: 20px;  --text-body-md--font-weight: 400;
  --text-body-sm: 12px;  --text-body-sm--line-height: 16px;  --text-body-sm--letter-spacing: 0.1px;  --text-body-sm--font-weight: 400;
  --text-label-lg: 14px;  --text-label-lg--line-height: 20px;  --text-label-lg--letter-spacing: 0.1px;  --text-label-lg--font-weight: 600;
  --text-label-md: 12px;  --text-label-md--line-height: 16px;  --text-label-md--letter-spacing: 0.2px;  --text-label-md--font-weight: 500;
  --text-label-sm: 12px;  --text-label-sm--line-height: 14px;  --text-label-sm--letter-spacing: 0.2px;  --text-label-sm--font-weight: 500;
  --text-mono-price: 15px;  --text-mono-price--line-height: 20px;  --text-mono-price--letter-spacing: -0.2px;  --text-mono-price--font-weight: 600;

  --spacing-gutter-xs: 4px;
  --spacing-gutter-sm: 8px;
  --spacing-gutter-md: 12px;
  --spacing-gutter-lg: 16px;
  --spacing-gutter-xl: 24px;
  --spacing-section: 32px;
  --spacing-page-margin: 16px;

  /* Tailwind v4: plain `rounded` reads --radius; v3's names mapped to the same pixel values */
  --radius-sm: 6px;
  --radius: 10px;
  --radius-md: 12px;
  --radius-lg: 16px;
  --radius-xl: 24px;

  /* v4's shadow-sm differs from v3's; keep Stitch's (v3) value */
  --shadow-sm: 0 1px 2px 0 rgb(0 0 0 / 0.05);
  --shadow-md: 0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1);
  --shadow-lg: 0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1);

  --ease-state-change: ease-out;
  --ease-surface-enter: cubic-bezier(0.2, 0, 0, 1);
  /* durations 120 ms and 200 ms as utilities (Q13) */
  --container-phone: 390px;
  --container-desktop: 1200px;
}
```

Other Tailwind v3 → v4 differences to keep the Stitch look: v4 borders default to `currentColor`
(Stitch always names a border color, so I set `outline-variant` as the base border color);
placeholder color (Stitch sets it explicitly); `ring-2` is explicit. The `px` values stay px, as
in Stitch.

File structure:
- `src/app/globals.css`: the tokens above (still the only place colors are written).
- `src/app/fonts.ts`: the next/font setup (§7).
- `src/components/ui/icons.tsx`: icons (§8), replacing today's hand-drawn set.
- `src/components/ui/styles.ts`: button, chip, input, card class sets from §3 (already holds
  `primaryButton`, `outlineButton`, `dangerButton`).
- New shared parts only where Stitch repeats them: `badge.tsx`, `stepper.tsx` (from
  `cart/line-controls`), `sheet.tsx` (filters, voice, tour cards), `notice.tsx`.
- DESIGN.md §3–§6, §8, §11 rewritten to the Stitch values; CLAUDE.md updated.

## 7. Fonts (next/font, self-hosted at build time; no request to Google from shoppers)

```ts
// src/app/fonts.ts
import { Alata, Instrument_Sans, Noto_Sans_Ethiopic, Spline_Sans_Mono } from 'next/font/google';

export const alata = Alata({
  weight: '400', subsets: ['latin'], display: 'swap', variable: '--font-alata',
  fallback: ['system-ui', 'sans-serif'],
});
export const instrument = Instrument_Sans({ // variable font: 400–600 used, one file
  subsets: ['latin'], display: 'swap', variable: '--font-instrument',
  fallback: ['system-ui', 'sans-serif'],
});
export const splineMono = Spline_Sans_Mono({
  weight: '600', subsets: ['latin'], display: 'swap', variable: '--font-spline-mono',
  fallback: ['ui-monospace', 'monospace'],
});
export const notoEthiopic = Noto_Sans_Ethiopic({ // variable 400–600; Amharic pages only
  subsets: ['ethiopic'], display: 'swap', variable: '--font-ethiopic', preload: false,
  fallback: ['Nyala', 'Ebrima', 'sans-serif'],
});
```

The `[locale]` layout adds `notoEthiopic.variable` and an Ethiopic-first body stack only when the
locale is `am` (Q15, Q16). next/font makes metric-matched fallbacks, so swapping fonts doesn't
shift the layout.

Character coverage (from Google's subsets and our message files):
- Oromo (Qubee) uses only basic Latin letters plus `’ « » · × – “ ” …`: all in the `latin` subsets
  of Alata and Instrument Sans. `→` (used in a few messages) is in neither; it falls back to the
  system font.
- Amharic: 186 different Ethiopic letters in `am.json`; Noto Sans Ethiopic's `ethiopic` subset
  covers U+1200–1399, U+2D80–2DDE, U+AB01–AB2E (all of them). Alata and Instrument Sans have none.

Sizes (woff2, measured from Google Fonts):

| Font | Weights used | File(s) | Size |
|---|---|---|---|
| Alata | 400 (only weight) | latin | 39 KB |
| Instrument Sans | 400, 500, 600 | latin, variable | 29 KB (three static files would be 3 × 29 KB) |
| Spline Sans Mono | 600 | latin | 12 KB |
| Noto Sans Ethiopic | 400, 500, 600 | ethiopic, variable | 194 KB (three static files: 3 × 193 KB) |
| **English / Oromo page** | | | **≈ 80 KB** |
| **Amharic page** | | | **≈ 274 KB** |

Latin-ext files (8–33 KB each) download only if a page shows such characters; ours don't.

## 8. Icons: inline SVG (decided 18 Dec 2026)

Decision: **inline SVG**, no Material Symbols font in any form. Follows the existing approach in
`src/components/ui/icons.tsx` (16 icons used by 45 files) and `src/components/voice/icons.tsx`:

- **One named component per icon** (`SearchIcon`, `CartIcon`, …), as today. Named exports keep
  each page's HTML to the icons it uses, and a Client Component that imports one icon gets only
  that icon in its JavaScript (a name→path map would pull every icon into every client bundle).
- **Same shared props**: `aria-hidden`, `focusable="false"`, `fill="currentColor"` so the icon takes
  the text color, size from the caller's class (`size-5` = 20 px, `size-[18px]` …, the Stitch
  sizes in §3). The props change from today's stroked 24-unit drawings to Material's filled paths
  (`viewBox="0 -960 960 960"`).
- **Exact Stitch look**: the official Material Symbols **Outlined** SVGs at weight 400, grade 0,
  optical size 24, fill 0; `check_circle` also filled (fill 1). Paths are copied into the component
  file once; the app downloads nothing at run time.
- **Today's 16 icons are redrawn** with their Material equivalents (search, language, expand_more,
  chevron_right, check, shopping_cart, help, add, remove, delete, undo, error, shopping_basket,
  call, send, close). Names stay, so the 45 importing files don't change. The 2 voice icons (mic,
  stop) are redrawn **in their own file** (`src/components/voice/icons.tsx`, done 18 Dec 2026): a
  client chunk that uses an icon carries its whole file, so moving them would add them to the
  cart and checkout pages.
- **Client icons, one file each** (18 Dec 2026): the 8 icons Client Components use (error, check,
  remove, add, delete, undo, search, expand_more) live in `src/components/ui/control-icons/`, one
  file per icon, re-exported by `icons.tsx`. Turbopack copies a whole module into every client chunk
  that imports from it, and the cart and checkout pages also load the prefetched cart, checkout and
  order-lookup chunks, so one shared file put all 8 drawings on each page 3 times: 153.5 KB of
  JavaScript against the 153 KB budget. One file each keeps them at what each chunk draws.
- **Only icons a rebuilt page actually uses are added**, at most the 77 in §3; icons for features
  we drop (Q7, Q9) are left out. Each icon is about 0.3–0.6 KB of markup, no JavaScript for
  icons in Server Components.
- Meaning stays in visible text next to the icon (DESIGN.md §5); an icon-only button gets an
  `aria-label` from the messages files.

Source: Google's published Material Symbols SVG files (Apache-2.0), one file per icon and fill,
downloaded 18 Dec 2026 (81 icons + filled `check_circle`, 82 files, 130–1,135 bytes, median
408 bytes; each is one `<path>` in `viewBox="0 -960 960 960"`, nothing else). Kept outside the repo; the
paths are copied into `icons.tsx` in build step 3.

## 9. Performance targets

- JS: unchanged budget, ≤ 153 KB gzipped per route (fonts and SVG icons add no JS).
- Fonts: ≈ 80 KB (en, om) / ≈ 274 KB (am) as above; icons: no font, a few KB of inline markup per page.
- First view of home or category ≤ 500 KB in total (DESIGN.md §8): fine for en and om. For
  Amharic, fonts alone are ≈ 274 KB, so the budget is tight; I will measure it and report.
- Tested with Lighthouse mobile and Playwright at "Slow 4G" with CPU slowdown ×4:
  **LCP < 2.5 s, INP < 200 ms, CLS < 0.1**, Lighthouse performance ≥ 90.

Baseline of today's app (dev server on port 3000, dev mode, so the Next.js "N" button shows):
`design-reference/baseline/` has the gate plus home, category (vegetables), product (red onions),
search with no results, order lookup, 404, empty cart, cart with one item and checkout, each at
390×844 and 1280×800, in en, am and om (56 full-page PNGs).

## 10. Build order (after your answers)

1. **Tokens**: new `@theme`, every class in the app renamed to the new tokens, contrast test
   updated, DESIGN.md rewritten. Check: build, tests, screenshots against the baseline.
2. **Fonts** (`fonts.ts`, layout), with the Amharic-only Ethiopic font.
3. **Icons**: Material Outlined paths in `icons.tsx` (§8), same component names.
4. **Shared parts** from `part_4_small_components`: buttons, chips, inputs, selects, checkboxes,
   cards, badges, stepper, notices, sheet, bottom bar.
5. **Header and footer** (phone and desktop), keeping every `data-tour` target and the Talk start.
6. **Pages, one at a time**, phone and desktop together: home → category / all products / search →
   product → cart → checkout → order and tracking → language gate → tour → shopping helper →
   seasonal banners → 404 / 500 / notices.
7. **Admin**: tokens only (Q17).

Each step: `npm run build`, `lint`, `typecheck`, `test`, `test:e2e`; Playwright at 390×844 and
1280×800 in en, am and om, next to the Stitch screen; new am/om text marked "needs native review";
then I wait for your review.

## 11. Skills for the build (approved 18 Dec 2026)

Visual decisions come from Stitch and this plan, so no skill may choose colors, fonts, layout or
motion. Skills are used for process, checks and code quality only.

| Skill | Installed | Use |
|---|---|---|
| `stitch-to-code` | yes | **Every page.** Its four phases (discover, reconcile, implement, check the rendered page) are the build steps in §10; "existing product" mode, so Stitch controls with no real feature behind them are removed, never faked. |
| `web-design-guidelines` (project) | yes | **Every page**, as a review after building: labels, focus rings, forms, touch, motion, images. Local pinned rules. |
| `vercel-react-best-practices` (project) | yes | **Every component**: Server Components first, no new client JavaScript, no waterfalls. Skip its rules that need new packages (`SWR`, `better-all`). |
| `i18n-check`, `new-feature-checklist` (project) | yes | Every step (CLAUDE.md). `payment-review` when checkout or order pages change. |
| `ui-ux-pro-max` (the `ui-ux-pro-max` skill only) | yes | **Selective**: its UX rules for missing states (loading, empty, error, forms, navigation). Not its style, palette, font or GSAP advice. Two of its rules conflict with Stitch and lose: 16 px base text (Stitch body is 14 px) and "no fixed px container widths" (Stitch is 390 / 1200 px). |
| `ui-styling`, `design-system`, `banner-design`, `brand`, `slides` (UI/UX Pro Max bundle) | yes | **Not used.** `ui-styling` builds on shadcn/ui and Radix (new packages, client JavaScript, forms that need JavaScript); `design-system` duplicates §6. |
| `frontend-design` | yes | **Not used** for Stitch pages: it is for new, original visual directions, which this work must not add. Only if you later ask me to design the missing screens (§2). |
| Impeccable 0.1.51 | partly | **After each step, audit only** (your instruction). Its main skill is not invocable, so I follow its audit reference (`reference/audit.md`) by hand: five scored dimensions (accessibility, performance, theming, responsive, implementation integrity), P0–P3 findings, report only, it changes nothing. Two parts are held back: (a) its **detector**, which the integrity dimension uses, is a program `impeccable-windows-x64.exe` (27 MB) that its launcher downloads from `github.com/pbakaus/impeccable/releases` (tag `engine-v0.1.51`, SHA-256 checked) and runs: **declined 18 Dec 2026, not downloaded or run**; that dimension is judged by reading the code and the rendered page, and each report says the detector did not run; (b) its **"save the report" step** (`impeccable audit-storage write`) can send the report to Impeccable's service: **never run**; reports go in the step report instead. Its other agents (finish reviewer, documenter …) are not used: they judge against Impeccable's own design brief and rewrite DESIGN.md. |
| `stitch` | on disk, user-only | A shortcut you can type (`/stitch implement …`) that hands over to `stitch-to-code`; adds nothing. |
| Perf Profiler 1.0.0 (community, MIT, Anthropic Directory) | **installed 18 Dec 2026** (not yet offered in this session) | **Inspected** at the reviewed commit `0b19c0d` of `github.com/petrovicistefan/claude-code-plugins/perf-profiler`: one skill, two commands (`/perf-profiler:perf-audit`, `/perf-profiler:perf-compare`), one Python script `perf_report.py` (221 lines, standard library only: no packages, no other programs started). No hooks, no connectors, no agents. **Network:** only with `--psi`, which sends the tested address (and an API key, if given) to Google PageSpeed Insights; otherwise it only reads a Lighthouse JSON file. **Files:** writes only with `--save`; its Lighthouse commands write `lh-*.json` into the current folder. **Needs:** Python 3 (installed, run as `python -I`), Chrome (installed) and Lighthouse, which is **not installed**: `npx lighthouse` downloads it at run time. **How we use it:** Lighthouse through `npx` (approved 18 Dec 2026) (nothing added to `package.json`), only against `http://localhost:3100`, reports saved under `test-results/lighthouse/` (git-ignored), never `--psi`; then `perf_report.py` explains the report. Its advice that would add packages (`@tanstack/react-virtual`) or change the Stitch look (`font-display: optional`) is reported, not applied. |

**Rules for every skill (your instructions, 18 Dec 2026):**
- `design-reference/stitch/` is the design authority. Skills are used **only for verification**:
  accessibility, contrast, touch targets and focus, i18n completeness, code quality, performance
  and responsive bugs. No skill's own look, palette, fonts or layout is applied.
- A skill that recommends a visual change: listed in the step report as a **suggestion** (what, the
  skill, the reason), never applied until you approve it.
- After each step I fix only what does not alter the Stitch design: bugs, missing labels and names,
  overflow, and contrast failures you have approved a fix for (e.g. the `outline` token, §4).
- No frontend-design (or any design skill) generates or restyles Stitch screens.

## 12. How each page is verified (the gate before I report a page done)

Each page is built and checked on its own, then I stop for your review. "Page" includes every
state Stitch draws for it (empty, error, out of stock …). A page passes only when all of A–G pass, or
a failure is listed in the report as a deviation for you to decide. Never from reading the code
alone: every check below is run against the rendered page.

**Where:** the production build on `localhost:3100` (`node e2e/serve-test-build.mts 3100`, test
database), not the dev server. **Sizes:** 390×844 and 1280×800, plus 360×780 (smallest phone,
DESIGN.md §5) and the two widths either side of the breakpoint (Q5). **Languages:** en, am, om.

### A. Looks like Stitch (stitch-to-code, phase 4)
1. The approved Stitch screen(s) for the page and state (§2, Q18), rendered and screenshotted at the
   same size (needs Q20; without it, step 2 only).
2. Computed styles, read with Playwright from the live page, compared with §3 for each key element
   (heading, body text, price, primary and secondary buttons, card, input, chip, badge): font family,
   size, line height, letter spacing, weight, color, background, border, radius, padding, gap, icon size.
   Any difference is fixed or listed.
3. Side-by-side screenshots (ours | Stitch) for each size and language in
   `design-reference/compare/<page>/`, looked at, not just saved.
4. Same data on phone and desktop layouts; no Stitch control without a real feature (Q7).

### B. Nothing broke (existing behaviour)
5. The specs that cover the page pass, plus the full `npm run test:e2e`, `npm test`, `npm run build`,
   `npm run lint`, `npm run typecheck`:

| Page | Specs |
|---|---|
| Home | `home`, `buy-again`, `banners-shop` |
| Category, all products, search | `browse`, `catalog`, `search` |
| Product | `catalog`, `cart`, `buy-again` |
| Cart | `cart`, `lists`, `delivery` |
| Checkout | `checkout`, `delivery`, `payments` |
| Order, tracking | `tracking`, `payments` |
| Gate, tour | `tour` |
| Shopping helper | `voice` (+ `src/server/voice` unit tests) |
| Banners | `banners-shop`, `banners` |
| 404, 500 | `home`, `catalog`, `checkout`, `admin` |
| Admin (tokens only) | `admin`, `banners` |

6. **Before the JavaScript files load:** the existing tests that block `/_next/static/**/*.js`
   (checkout, cart, browse/filters, search) pass. Any new or changed form on the page gets the same
   test: it must post as a plain HTML form and show its answer.
7. `data-tour` targets (`TOUR_TARGETS`) are all present (`tour`, `home`, `checkout`, `delivery` specs and
   `src/lib/tour.test.ts`); the Talk button still opens the shopping helper.
8. Prices, totals, delivery fees and payment rules: no change to `src/server/` or `src/actions/`
   logic in a design step. If a step must touch one, `payment-review` runs and I say so first.

### C. Accessible
9. After each step, three audits, run in this order, each reported in full: `web-design-guidelines`
   (every changed file, `file:line`), `i18n-check` (E below), and the Impeccable audit, report only
   (§11). Findings that don't alter Stitch are fixed and re-checked; visual changes are listed as
   suggestions for your approval.
10. Keyboard: Tab through the page; every control reachable in order, visible focus ring, sticky
    header and bottom bar never cover the focused control; sheets trap and return focus; Escape closes.
11. Playwright accessibility snapshot: one `h1`, headings in order, every button and link has a name
    (icon-only buttons get a translated `aria-label`), every input a label, errors tied to fields.
12. `src/design/contrast.test.ts` holds every text/background pair the page uses (§4); touch targets
    measured against Q2's answer; `prefers-reduced-motion` turns motion off; 200 % zoom still usable.
13. Optional, only if you approve the dev package: automatic axe checks (`@axe-core/playwright`).

### D. Fast (DESIGN.md §8, §9 here)
14. The data budget test (`e2e/home.spec.ts`: script ≤ 153 KB, first view ≤ 500 KB) passes; I extend it
    to **am and om** (Amharic adds ≈ 194 KB of font) and to any new route.
15. Core Web Vitals with Playwright and Chrome's own throttling (no new tool): network "Slow 4G"
    (1.6 Mbps down, 750 kbps up, 150 ms latency), CPU ×4, cold cache, phone size. LCP < 2.5 s,
    CLS < 0.1 (read with `PerformanceObserver`), INP < 200 ms (Event Timing, on the page's main tap:
    add to cart, stepper, choose time …). Median of 3 runs, compared with the same measurement on
    the baseline build.
16. Fonts and icons: network log shows only the expected font files per language (§7), no request
    to Google, no icon font; images have width and height, lazy below the fold.
17. Lighthouse mobile and desktop through `npx lighthouse` (approved 18 Dec 2026), 3 runs each on
    `http://localhost:3100`, reports in `test-results/lighthouse/`, read with Perf Profiler's
    `perf_report.py` (and `--compare` against the baseline build). Target: performance ≥ 90.

### E. Languages
18. `i18n-check`: no hard-coded text, keys in all three files, new am/om strings marked "needs native
    review"; at 360 and 390 px nothing clips or overflows in om (longest) and am (tallest).

### F. Report
19. For each page: what changed, the screenshots (ours | Stitch | baseline), the numbers from D,
    every deviation from Stitch with its reason, every failing check with its output, the needs
    native review list. Then I wait for your review before the next page.

