# Milestone 8.6 plan: shopping features (search, filters, buy again, delivery promise, cart)

Status: **approved on 2026-12-17 with the recommended answers in §17** (verification A + B, search
option A + transliteration, lists for B only and no sharing link, free delivery per area and off
by default, default "Refund me", gallery and brand filter hidden until there is data, delivery line
on every page, captions first and sounds optional, 48 px targets, stop and ask before any budget
raise). Built step by step (§14), with a report after each step. Only the interaction patterns of large
marketplaces are used; the look stays Alizon's (DESIGN.md).

## Built differently from this plan

Step 1 (search), 2026-12-17:
- **One migration per step**, not one for the milestone: step 1 is `0007_search_term_counts.sql`.
- **Old search counts** (over 180 days) are deleted now and then while counting (like the rate
  limits), not by the frequent job.
- **The no-results page** has no best sellers yet; they come with step 2.
- **Close spellings only when nothing matches exactly**: a word like "rice" never pulls in "price".
  The page then says the results are close, not exact.
- **Amharic in Latin letters** is stored two ways per word (with and without the short "i":
  "dnch" and "dinich"), and with ቀ as q and k. Existing rows need `npm run jobs -- rebuild-search-text`
  once after deploying (done on `dev`).
- **Suggestions** are plain DOM code (no React) loaded on the first focus of the search field;
  the API sends text already translated and formatted.

Step 2 (filters, sort, best sellers), 2026-12-17:
- **Brand is a text column on products** (`products.brand`, migration `0008_product_filters.sql`),
  not a `brands` table: brands are proper nouns, not translated, and the filter lists the ones in use.
- **Category pages stay static.** They show the first 24 products with the filter and sort; choosing
  one, or "Show more", opens `/products?cat=<category>` (same heading, filters applied there).
- **The filter panel opens in place** (a `<details>` above the list, on phones and wide screens),
  not as a bottom sheet or a left column: no script, no extra CSS layer.
- **Multiple values are repeated keys** (`cat=a&cat=b`, what a plain form sends), and prices in the
  address are whole birr (`min=50`), turned into santim on the server.
- **Best sellers** show on the no-results page; the home page shelf waits for step 5 (Buy again),
  so the home page doesn't load the Add button's script before then.
- Options that would change nothing are hidden (brand, organic and local until products have them).

Step 3 (product page, delivery promise), 2026-12-17:
- **Extra photos** are in `product_images` (migration `0009_product_images.sql`), in the order they
  were added (no position column); the main photo stays `products.image_key`. Up to 4 extra.
- **The delivery line is in the shop header** (home, products, search, cart, checkout, order pages),
  not in the buy box. The home page changed from `ensureStatic = 'navigation'` to `'prefetch'` (its
  HTML and link prefetches stay static; only the line renders per request). Category, product and
  not-found pages stay fully static and leave the line out, and so does "Find your order": a form
  posted there without JavaScript would get a blank screen from a streaming page.
- **Without an area** the line says delivery is across Jimma and the area is chosen at checkout
  (plain text, no link: a one-line link is too small a target).
- **The cart's countdown** ("Order within …") comes with step 4 (cart).
- The buy box layout is unchanged (the Add bar is already sticky at the bottom on phones).

Step 4 (cart), 2026-12-17:
- **Saved-for-later lines have a cookie of their own** (`alizon_saved`, HttpOnly, at most 20), not
  a second list inside the cart cookie: the header's item count reads the cart cookie in the
  browser and never sees them. The cart cookie is `v2` only for the replace flag (`v2.12x2r.7x1`);
  `v1` is still read.
- **The choice is one toggle**, "If it runs out, bring something similar" (off = refund, the
  default), saved as `order_items.replace_if_out` (a boolean, migration `0010_cart_options.sql`),
  and shown on the admin order page and the packing slip.
- **Free delivery** is `delivery_zones.free_delivery_over_santim` (empty = none), set on the
  admin areas page and audited; the fee rule is the one `deliveryTotals()` used by cart and checkout.
- **The countdown** shows on the cart and checkout summaries; its slot comes from the cached
  next delivery (up to a minute old), the minutes from the clock when the page loads.
- The minimum-order notice also gets a bar. "Only N left" now shows whenever fewer than 5 are left.

Step 5a (Buy again, Order again, past orders), 2026-12-17; saved lists follow as step 5b:
- **"Show my past orders" is a box on the "Find your order" form** ("Also show what I bought
  before with this phone"), not a page of its own: same number + phone check and rate limits. When
  ticked, the signed HttpOnly cookie `alizon_history` (`PHONE.HMAC`, 90 days) proves the phone.
  It only feeds Buy again; order pages still open only with the order's own grant.
- **"Forget this phone"** is on the home page's Buy again shelf, which shows the masked phone
  (the lookup page must stay static, so it can't read the cookie).
- **"Order again" is on the order page only.** A tracking link (/t/…) doesn't grant the
  order, so the tracking page has no button. The cart's notice ("2 products from order … are in
  your cart, at today's prices", then not available / fewer packs / cart full / price changed)
  comes from a 5-minute HttpOnly cookie (`alizon_reorder`, ids and old prices only) that any cart
  change forgets. It is not deleted on reading: pages can't change cookies.
- **Buy again** counts paid and later orders (`paid`, `packing`, `out_for_delivery`, `delivered`)
  and lists the 8 most recently bought products. Products no longer sold are left out.
  Orders this browser can see went from 10 to 20.
  On the cart it is a list with plain-form Add buttons (no script), leaving out what is in the cart
  or saved. On the home page it is product cards, with Best sellers below.
- **The cart and checkout headers don't prefetch the home page**: its shelves' Add button script
  would otherwise put those pages over 153 KB (approved instead of raising the budget).
- **"Usually buys"** (admin order page, customer section): the 5 products most bought with the
  order's phone in 6 months, paid and later orders only, read only.

Step 5b (saved lists), 2026-12-17:
- **Pages:** `/lists` (my lists, new list), `/lists/[id]` (products at today's prices, − / + and
  Remove, Add all to cart, rename, delete after "Delete this list?"), `/lists/add?product=|cart=1|order=`
  (pick a list or start one with those products). Links: product page "Add to a list", cart "Save
  this cart as a list", order page "Save these products as a list", footer "My lists". Plain forms,
  no client script; every action answers with a redirect (codes in the address, never the name typed).
- **Owner:** `keyedHash('list-owner', phone)` from the history cookie; without it the pages explain
  "Find your order" with the box ticked. Ids are 128-bit random; another owner's list, a made-up id
  and a deleted list all answer "not found".
- **Limits:** 5 lists (creates for one owner run one after another, so two at once can't make a
  sixth), 50 products a list (adding is all or nothing), 1–99 packs, names 1–60 letters. Products
  no longer sold can't be added; an order can be used only if this browser may see it.
- **Add all to cart** shares Order again's code (`addLinesToCart`) and its cart notice ("N products
  from your list are in your cart…"), with no price-changed lines (a list keeps no prices).
- **Rate limit:** 60 list changes per owner per 10 minutes. Reads get no limit of their own (the
  plan said per-session and per-address limits): they need the proved phone, which the lookup's
  limits already guard, and an id can't be guessed.

Step 6 (tour, voice, privacy, docs), 2026-12-17:
- **Tour:** two new steps after Search, `delivery-promise` (the header's "Next delivery" line) and
  `filters` (the sort and filter bar, on the first category page, before Add). The Search caption
  mentions suggestions. **No Buy again step:** the tour is for first-time shoppers, who have no Buy
  again shelf, and a step that only says "not on this page" would confuse them. **Sound is
  optional per step:** the two new steps have captions only (no Play button) until the MP3s are
  recorded (question 9); add `"audio": "/audio/<locale>/<id>.mp3"` to the step when they are.
- **Voice:** `search_products` takes `sort` (cheapest, most_expensive, best_selling, newest),
  `inStock`, `organic`, `local` and `maxBirr` (not `maxPrice`: tool parameters never say "price"),
  applied with the search page's own filter rules. **No `category` argument:** the model knows no
  category slugs, and the query words already name the product. New tool `reorder_last_order` (12
  tools): the most recent order this browser may see; the model learns only how many products and
  the names of those that can't be added; the Yes runs "Order again" and opens the cart with its notice.
- **Privacy page:** new section `#keep` ("What we keep"): search counts, the history cookie and
  "Forget this phone", saved lists (hashed phone), the 5-minute reorder cookie, suggestions from our
  own server.

## 0. Things to know before reading

1. **There is no Milestone 8.5 commit.** `git log` ends at `0565a3f` (Milestone 8). If 8.5 was
   done elsewhere (another branch or session), tell me where; if it was something else, tell me what,
   because this plan assumes nothing from it.
2. **One fix is uncommitted**: the speech fix (no `sample_rate`, default model
   `gemini-3.8-flash-tts`, raw audio wrapped as WAV, a speech 429 no longer pauses the helper).
   Without it the helper cannot speak. I suggest committing it first, apart from this milestone.
3. **The JavaScript budget is the biggest constraint.** The cart and checkout pages are at 153.0 of
   153 KB. Everything new on those pages, and everything in the header, must be server-rendered or
   loaded only on a tap (the way the tour and the helper load). Section 12 says how. If a step
   cannot fit I will stop and ask before raising the budget, as in Milestone 7.
4. **The catalog is small** (a few dozen sample products now, planned to stay in the hundreds). Several
   choices below (filtering in the app, no search engine) are right for that size and say where they
   stop being right.
5. This milestone touches **order placement** (substitution preference saved on order lines, an
   optional free-delivery threshold that changes the delivery fee) and **the schema**. The
   `payment-review` skill applies to those parts, and they wait for your approval (this plan).

## 1. What exists today (reused, not rebuilt)

| Need | Already there |
|---|---|
| Search | `searchProducts()` (`src/server/catalog.ts`): every word must be a substring of `products.search_text` (names in all three languages + "Other names"), normalized by `src/lib/search-normalize.ts` (accents, apostrophes, doubled letters, Amharic look-alike letters). A `pg_trgm` GIN index on `search_text` exists. Search is a plain GET form, cached per query. |
| Product card / grid | One `ProductCard` (photo, name, size, price, Add) on every list. |
| Product page | Static page (prerendered), one photo, `AddToCartBar` (sticky bar). |
| Cart | Cookie `alizon_cart` = `v1.<productId>x<qty>…` (ids and quantities only), priced on the server from the database (`getCart`, `priceLines`): fee from the chosen area, minimum order shortfall, stock issues. |
| Delivery times | `getDeliveryOptions(zoneId)`: open slots for 7 days, past cutoff and full ones removed; times on the Ethiopian clock via `delivery-text.ts`. Area in cookie `alizon_zone`. |
| Order access | Cookie `alizon_orders`: signed `NUMBER.TOKEN` entries for up to 10 orders (orders placed in this browser, or found with number + phone), 90 days (`order-access.ts`). Lookup is rate limited (`lookupPerAddress`, `lookupPerOrder`). |
| Past orders | `orders` (customer phone, status, slot) and `order_items` (name, size, unit price, quantity at the time of the order). |
| Rate limits, logging, audit | `consumeRateLimits`, `log()` with redaction, audit log. |
| Voice | 11 tools; `search_products` takes only a query. |
| Tour | 9 steps with `data-tour` targets, captions and one MP3 per step per language. |

## 2. Routes and handlers

New or changed (all server functions live in `src/server/`, routes only wrap them):

| Route / handler | What |
|---|---|
| `GET /api/search/suggest?q=&locale=` | Autocomplete: up to 6 products (image key, name, size text, price text, href) and up to 3 categories. Same-site, min 2 letters, 100-letter cap, public cache of 60 s per (locale, normalized query), rate limited per address. Returns nothing personal. |
| `/[locale]/search` (changed) | Search results with filters, sort, "show more", applied-filter chips, and the new no-results page. |
| `/[locale]/categories/[slug]` (changed) | Same filters, sort and "show more". |
| `/[locale]/products` (new) | "All products" with the same filters (the target of "Best sellers" and "New" shelves). |
| `/[locale]/products/[slug]` (changed) | Gallery, buy box, delivery promise, related products. |
| Home `/[locale]` (changed) | Shelves: Buy again (returning shoppers), Best sellers. Stays prerendered; the Buy again shelf is a dynamic island inside `<Suspense>`. |
| `/[locale]/cart` (changed) | Save for later, substitution choice, free-delivery progress, delivery promise and countdown, Buy again shelf, reorder summary. |
| `/[locale]/orders/[number]` and tracking page (changed) | "Reorder" button (Server Action). |
| `/[locale]/orders/verify` (new) | "Show my past orders": order number + phone (the tracking-style lookup), then sets the history cookie. |
| `/[locale]/lists`, `/[locale]/lists/[id]` (new) | Saved lists: create, rename, add items (from the product page, cart or a past order), change quantities, "Add all to cart", delete. |
| Server Actions | `reorder(orderNumber)`, `saveForLater`, `moveToCart`, `setSubstitution`, list actions, `verifyHistory`. All validate input with zod and go through rate limits. |
| Admin (changed / new) | Product form: brand, organic, local, extra photos. Zone form: free-delivery threshold. New page "Searches" (top terms, searches with no results). Order page: "Usually buys" and the substitution choice on each line. All changes audited. |
| Job `frequent` (changed) | Deletes search counters older than 180 days. |

## 3. Tables and migration (one migration, `0007_shopping.sql`)

| Change | Why |
|---|---|
| `brands` (id, name, unique name; brand names are proper nouns, not translated) and `products.brand_id` (nullable) | Brand filter. |
| `products.is_organic`, `products.is_local` (boolean, default false) | Grocery filters. "Unit type" needs no column: it is `size_unit` (weight, volume, pieces). |
| `product_images` (product_id, image_key, sort_order); the first image stays `products.image_key` | Gallery. Up to 5 photos per product. |
| `delivery_zones.free_delivery_over_santim` (nullable integer) | Progress toward free delivery. Empty = no free delivery (today's behavior). |
| `order_items.substitution` (`replace` or `refund`, default `refund`) | Per-item substitution preference, seen by staff. |
| `search_term_counts` (day, locale, term, searches, zero_results; unique on day + locale + term) | Anonymous search log: counters only, no time of day, no address, no session. |
| `saved_lists` (id, owner_key, name, created_at, updated_at) and `saved_list_items` (list_id, product_id, quantity) | Saved lists. `owner_key` = keyed hash of the phone number, so the table holds no phone numbers. At most 5 lists of 50 items per owner. |
| `products.search_text` rebuilt (data step, no schema change) | Adds the Latin spelling of Amharic names (section 4). |

No new extension: `pg_trgm` is already installed. No change to payments, order statuses or totals
except the optional free-delivery fee rule (section 9). Best-selling needs no table (section 5).

## 4. Search: options and my recommendation (you choose)

The current search already handles accents, apostrophes, doubled letters and Amharic look-alike
letters, and finds a product only when every typed word is inside the stored text. It fails on
typos ("tomatoe"), on Latin spelling of Amharic names ("teff" finds ጤፍ only because someone typed
that alias), and it does not rank.

| Option | How | Typos | Cost / risk |
|---|---|---|---|
| **A. `pg_trgm` similarity + current substring match (recommended)** | Keep `LIKE` for exact parts; add `word_similarity(word, search_text)` with a threshold for words of 4+ letters; rank: word-start match, then substring, then similar. The trigram index exists. | Yes, 1 or 2 letters off | No dependency, no new extension. Short Amharic words (3 letters) are weak for trigrams, so exact match stays first. |
| B. Postgres full-text (`tsvector`, `simple` config) | Generated column + GIN index, `ts_rank`, prefix search. | No | There are no Amharic or Oromoo stemmers, so it gains little over A. |
| C. `fuzzystrmatch` (`levenshtein`, `dmetaphone`) | Extension available on Neon. | Yes | One more extension; dmetaphone is English-only. Not needed with A. |
| D. External engine (Meilisearch, Typesense, Algolia) | New service. | Yes | New service, cost, and data leaving our database. Too much for a few hundred products. |
| E. In-app fuzzy library (npm) | New dependency. | Yes | Not worth a dependency (CLAUDE.md asks first). |

**Recommendation: A, plus a small transliteration function in `src/lib/` (no dependency).** It turns
Amharic letters into Latin ("ጤፍ" → "tef") and the stored search text gets both. Then "teff", "tef" and
"ጤፍ" find the same product without anyone typing an alias, and a shopper who types Latin Amharic
(common on phones) is understood. It is tested like `search-normalize`. The "Other names" field stays
for what a rule cannot know ("shinkurt", "key sir").

Autocomplete: a client component loaded on the first focus of the search field (not part of the
first-load JavaScript), 200 ms debounce, minimum 2 letters, ARIA combobox (arrow keys, Enter,
Escape, `aria-activedescendant`), rows of 48 px with a 40 px thumbnail, lazy images. Without
JavaScript the field is the plain GET form it is today.

No-results page: the words searched, the closest products (trigram), the categories, the
best sellers, and "Ask the store" (phone / Telegram from the shop settings).

Search log: written with Next's `after()` from the results page (not from autocomplete, so
keystrokes are not counted), as a counter upsert. A term is **not logged** if the redactor
(`src/server/voice/redact.ts`: phones, order numbers, emails) removes anything, if it has a run of 6+ digits, or if
it is over 40 letters. It is stored normalized. Admin "Searches" shows the top terms and the
terms with no results for the last 7 / 30 days.

## 5. Browse, filter and sort

- **URL is the state:** `?sort=price_asc|price_desc|best|new&cat=a,b&brand=1,2&min=5000&max=20000&stock=1&organic=1&local=1&unit=weight,volume,piece&show=48`. A zod schema with allow-lists parses it; unknown or malformed values are ignored (never an error, never put in SQL as text). Money values are santim integers with a ceiling.
- **Sort:** price low to high, price high to low, best-selling, newest (`created_at`). "Top rated" is not offered (no ratings). Default: today's order (category, then sort order), or relevance on search.
- **Best-selling:** sum of `order_items.quantity` for orders in `paid, packing, out_for_delivery, delivered` created in the last 30 days (`awaiting_delivery_payment` and unpaid orders do not count). One grouped query cached with `'use cache'`, hours, tag `catalog`; ties by sort order. With no sales yet it falls back to the default order.
- **Filtering in the app:** one cached list of active products with only the filter attributes (id, category, brand, price, stock flag, organic, local, unit, created, best-selling rank): about 100 bytes a product. A pure function applies the filters and sort, and computes the **count next to each option** the standard way (counts ignore the option's own group, so you see what ticking it would give). Then the page loads the cards for the visible ids. This is simple, testable and fast up to a couple of thousand products; past that, move it to SQL (noted as a `shortcut:`).
- **UI:** filter form is a plain GET form in a native `<details>`; on a phone it opens as a bottom sheet with an **Apply** button, on a wide screen it is a left column. Multi-select within a group (checkboxes), counts beside options, an "applied filters" row of chips whose X is a link that removes that one filter, and "Clear all". Works with JavaScript off and adds **no client JavaScript**.
- **Paging:** 24 products, then a "Show more" link (`?show=48`): server-rendered, shareable, back-button safe, no infinite scroll script.
- **Admin:** brand, organic and local on the product form; categories already exist.

## 6. Product page

- **Gallery:** the main photo plus thumbnails in a scroll-snap strip (CSS only, no carousel library, no autoplay); shown only when a product has 2+ photos. Thumbnails stay under 30 KB.
- **Buy box:** price (with old price), stock state, **next available delivery**, quantity stepper and Add (the existing `AddToCartBar`, sticky at the bottom on phones). On wide screens the same box is sticky beside the photo.
- **Delivery line:** the page stays prerendered; this line is a dynamic island inside `<Suspense>` that reads the area cookie and calls the cached delivery promise (section 9). No area chosen: "Choose your area to see delivery times" (links to the area choice).
- **Related:** up to 4 from the same category plus up to 4 best sellers, without the product itself and without duplicates. No recommendation engine.
- **Ratings later:** `ProductCard` gets an optional `rating` field (average and count) rendered in the size row only when present. Nothing is rendered or faked now.

## 7. Returning customers: Buy again, reorder, saved lists

### How returning customers are verified (you choose)

There is no SMS provider, and a one-time code would need one (new service, cost, a way to send
codes to Ethiopian numbers). I do not recommend it for launch.

| Option | How it works | Stores | Weakness |
|---|---|---|---|
| **A. This browser's orders (recommended base)** | Buy again uses the orders the browser already has access to through the signed `alizon_orders` cookie: orders placed here, or found with number + phone. | Nothing new. | New phone or cleared cookies: empty shelf until the shopper finds an order again. Raise the 10-order limit to 20. |
| **B. "Show my past orders" (recommended on top of A)** | The shopper enters an order number **and** the phone of that order (the existing tracking-style lookup, same rate limits). On success a second HttpOnly cookie `alizon_history` (signed, 90 days) proves that phone, and Buy again and saved lists use the phone's past orders. It returns product lines only, never names or addresses. | The phone in that signed HttpOnly cookie (their own phone, on their own device); privacy page says so. | Whoever knows one order number and its phone can see that phone's product history. Order numbers are random and shown only to the customer. |
| C. One-time code by SMS or Telegram | Code sent to the phone. | Phone, code hashes. | New paid service (SMS) or Telegram only for people who linked it. Later, if needed. |

**Placing an order does not unlock phone history** (anyone could type someone else's phone at
checkout). Only A (this browser's own orders) and B (order number + phone) do.

- **Buy again shelf** (home and cart): the 8 most recently bought products across the granted
  orders in `paid, packing, out_for_delivery, delivered` (not cancelled or expired), current price
  and stock, with the normal card and Add button. Empty for a shopper with no granted orders.
- **Staff:** the admin order page gets "Usually buys": the top products for that order's phone (by
  quantity, last 6 months). Admin only, read only, no audit entry needed for reads.
- **Reorder button** (order and tracking pages): adds every available line to the cart at its
  **current** price, quantity lowered to stock; then shows a summary on the cart page: added,
  unavailable (with names), price changed (old and new price). The summary travels in a short
  HttpOnly cookie (product ids only, 5 minutes, read once), not in the address. The order must be
  one the browser may see (A or B).
- **Saved lists** ("my weekly basket"): owned by the verified phone (B only; with A the Lists link
  explains how to verify). Create, rename, add from product/cart/order, edit quantities, **Add all
  to cart** (same availability and price summary as reorder), delete. Limits: 5 lists, 50 items.
  **Sharing by link: I recommend not at launch.** If you want it: a read-only link with a random
  128-bit token, a "stop sharing" button, and it shows only product names and quantities.
- **Rate limits:** `verifyHistory` reuses the lookup limits; reads of history and lists get
  per-session and per-address limits; list writes get a per-owner limit. Every history, list and
  reorder function takes the proof cookie from the server, never an id from the client, and the
  list URLs contain a random id that is also checked against the owner (so a guessed id shows
  "not found", the same answer as a missing list).

## 8. Delivery promise

One server function `nextDelivery(zoneId)` (cached 60 s per area, tag `delivery`) returns the first
open slot (today or later, before its cutoff, with places left) and its cutoff time. `getDeliveryOptions`
already filters cutoff and capacity; it only needs to expose the cutoff.

- **Header:** a calm one-line "Next delivery: Today, afternoon 3:00–5:00 (9–11 AM)" under the search
  row (Ethiopian clock, date style as the delivery pickers), in a Suspense island. With no area:
  "Choose your area for delivery times" (a link, no query). Adds about 24 px to the header and one
  cached query per page view with an area; no JavaScript.
- **Cart and product page:** the same line, plus on the cart (and checkout) the countdown
  "Order within 1 h 20 min for today's 3:00–5:00 delivery", only for a slot that starts today and
  only when its cutoff is under 3 hours away, in plain `text-muted` text with no red, no bold and
  no flashing. It is computed on the server and rounded to 5 minutes; it refreshes when the page
  loads, not every second (a ticking timer would cost client JavaScript on pages at the limit).
- **A slot that fills up:** the promise shows the next open slot at the next request. If the slot
  the shopper chose at checkout fills while they type, the existing checkout rule (capacity checked
  and reserved in the same transaction, then the "pick another time" message) already handles it;
  the cart line updates on the next load.

## 9. Cart

- **Progress:** "ETB 120.00 more for free delivery" (needs the zone's new
  `free_delivery_over_santim`; empty = not shown) and the existing minimum-order shortfall as a bar
  with text. Server-rendered, `role="progressbar"` with values.
  **Free delivery changes the fee** in `priceLines` and in checkout (fee becomes 0 at or over the
  threshold). The order's existing check `total = subtotal + fee` still holds. Both use the same
  function, with tests. This is the one money-rule change in the milestone.
- **Save for later:** moves a line out of the cart into a second list in the same cookie. Cookie
  `v2`: `v2.12x2r.7x1f` (flag `r` replace, `f` refund) plus `.l5x1` for saved-for-later lines;
  `v1` cookies are still read (tests). Size stays far under 4 KB (50 lines + 20 saved).
  "Move to cart" brings it back. Nothing is reserved for a saved line, and its price and stock
  show on the day it moves back.
- **Quantity edit:** exists; unchanged.
- **Substitution preference per line:** two choices, "Replace with something similar" and
  "Refund me" (default refund). A small form per line that works without JavaScript. The choice
  is saved on the order line (`order_items.substitution`) and printed on the admin order page and
  packing view, so staff know. No automatic substitution is built.
- **Stock warnings** exist (`issue`: unavailable / out of stock / limited); they get "only 3 left"
  wording when stock is under 5.
- **Fee breakdown:** items, delivery fee (or "Free"), total, each on its own line with the same
  formatter; delivery fee still shown before payment.
- **Server re-validation:** unchanged. Every price, fee and stock number is read again from the
  database when the cart is priced and when the order is placed.

## 10. Tour, voice, privacy, admin

- **Tour:** new `data-tour` targets `filters`, `buy-again`, `delivery-promise` (added to
  `TOUR_TARGETS` and the lists in CLAUDE.md and DESIGN.md; no existing target is renamed or
  removed). The `search` step's caption mentions suggestions. New steps: Filters and sort (on a
  category page), Buy again (home/cart, only shown when the shelf exists), Delivery promise. Captions in 3
  languages (am/om marked for review) and **three new MP3s per language** (see question 9).
- **Voice:** `search_products` gets optional `sort`, `inStock`, `organic`, `local`, `maxPrice`
  (in birr) and `category`; a new tool `reorder_last_order` (from the orders this browser may see,
  option A only, asks Yes/No on screen like every cart change, and shows what was unavailable). No
  personal data goes to Gemini: only product names and counts. The count of tools changes from 11 to 12;
  `definitions.test.ts`, the eval phrases and the system prompt are updated.
- **Privacy page** (new section "What we keep", three languages): search counters without any
  identifier; the history cookie (phone, signed, HttpOnly, 90 days) and how to remove it
  ("Forget this browser" button); saved lists (hashed phone, items); the short reorder summary
  cookie; autocomplete text goes to our server only (not to Google; the voice section stays as is).
- **Admin:** described in section 2; all edits audited (who, what, before/after).

## 11. Quality, performance and privacy

- 390x844 first, checked also at 360 px and 1280x800; targets at least 48 px (the existing rule;
  your brief says 44 px, I keep 48 as DESIGN.md §5 says); labels with icons; `om` and `am` checked.
- Images: lazy, sized, thumbnails of autocomplete 40x40 from the existing image URLs.
- Customer data (phone, orders, lists) only after verification (A or B), rate limited, no guessable
  URLs: order numbers and list ids are random; history is returned as product lines only.
- No customer data in logs; search terms are redacted before counting.

## 12. JavaScript budget plan

First-load JavaScript today: 153.0 of 153 KB on cart and checkout. Rules for this milestone:

1. Filters, sort, chips, shelves, gallery, buy box layout, delivery line, progress bars, save for
   later and substitution: **server-rendered, no client JavaScript** (plain forms and links).
2. Autocomplete: dynamic import on the first focus of the search field, with a tiny listener
   (target: under 150 bytes gzipped added to the first load).
3. Anything else interactive is loaded on tap, as the tour and helper are.
4. I measure the first load after each step (`e2e/home.spec.ts` budget tests). If the cart or
   checkout pages go over 153 KB, I stop and ask before raising the limit (as in Milestone 7).

## 13. Tests

**Unit and database (Vitest):**
- Search matching in am, om and en: accents, apostrophes, doubled vowels, Amharic look-alike
  letters, Latin spelling of Amharic names, typos (1 and 2 letters), short words, ranking order,
  empty and very long queries, wildcard characters (`%`, `_`) and SQL-looking text.
- Transliteration table (round trips for a list of grocery names).
- Filter and sort: every filter alone and combined, multi-select, price edges (min = max, min > max),
  counts next to options (ignore their own group), "show more" paging, the URL parser (unknown
  values, repeated keys, huge numbers, arrays), stable ties.
- Best-selling: counts only paid/packing/out/delivered, 30-day window edges, ignores cancelled,
  expired, pending and cash orders not yet delivered, ties, no sales.
- Delivery promise: first open slot, cutoff, full slot skipped, no slot, the Ethiopian clock text,
  countdown rounding, "today only, under 3 hours".
- Free delivery: fee is 0 at the threshold, not below, empty threshold = today's fee; order total
  check holds; cart and checkout give the same fee.
- Cart cookie v2: parse and write, v1 still read, flags, saved-for-later, limits, garbage input.
- Reorder: available, out of stock (lowered), unavailable, price changed up and down, product
  deactivated, summary cookie read once, duplicates in the cart.
- Search log: redaction, digits, long terms, counter upsert, retention job.
- Voice: new tool arguments strict, `reorder_last_order` asks first, nothing personal reaches the
  model.

**Security tests:**
- Another customer's history, lists and orders: wrong phone, wrong order number, forged or
  edited proof cookie, cookie from another order, guessed list id, list of another owner,
  guessing order numbers (rate limit hits), reorder of an order the browser has no access to.
- Rate limits: verification, history reads, list writes, suggestions per address.
- Injection: SQL-looking text and wildcard text in search and in every filter and sort parameter;
  oversized parameters; script in a list name (escaped); prototype-style keys in the URL.
- A leak test like Milestone 8: no phone, order number or search term text in logs.

**End to end (Playwright, am, om, en, 390x844 and one run at 1280x800):** search with autocomplete
(keyboard and tap); filter, sort, chips, clear all, back button, shared URL; product page buy box
and gallery; add to cart; reorder from a past order with one product made unavailable and one
price changed; Buy again shelf after verification; saved list to cart; delivery promise in the
header and cart; cart with free-delivery progress; the tour's new steps; the voice flow still
works; the JavaScript budget on every page.

I also check the layouts at 390x844 and 1280x800 with the Playwright MCP.

## 14. Order of work

1. Search (transliteration, trigram, suggestions, no-results, log, admin page). 
2. Filters, sort, best-selling, paging, brand/organic/local fields.
3. Product page (gallery, buy box, related) and the delivery promise.
4. Cart (cookie v2, save for later, substitution, free delivery) — the payment-review part.
5. Buy again, reorder, verification and lists.
6. Tour, voice and privacy updates; documentation; full test run.
Each step ends with lint, typecheck, tests and the budget check; I report after each.

## 15. Risks

| Risk | Handling |
|---|---|
| JavaScript budget | Section 12. |
| Header query on every page, Neon connections are slow from the developer PC (2.5–17 s) and fast in production | Cached 60 s per area; skip the query when there is no area; skeleton keeps the layout. |
| Changing the cart cookie format | `v1` still readable, tests for both; a cart is lost only if the cookie is garbage. |
| Free delivery changes a money rule | One shared function, tests for cart and checkout, `payment-review` run, your approval. |
| History cookie holds a phone number | HttpOnly, signed, 90 days, shown on the privacy page, "Forget this browser" button; option A needs none. |
| Search ranking surprises | Ranking function unit-tested with a fixed list of grocery names in 3 languages; the admin Searches page shows what really fails. |
| Amharic and Oromoo wording | All new am/om strings marked "needs native review" (expect about 150 strings). |
| Product page and cache | Page stays prerendered; per-shopper parts are Suspense islands. |
| Orders from the same phone as another person (a gift, a shared phone) | History shows only product lines, never names or addresses. |

## 16. Not in scope (as you asked)

- **Wishlist / favorites:** not built.
- **Ratings and reviews:** not built, no fake data. The card and list have an optional slot (section
  6). To add later: `product_reviews` (product, order line proving the purchase, 1–5 stars, text,
  moderation status), review moderation in the admin, and stored average and count per product
  (the "top rated" sort).
- **Subscribe and Save:** would need `subscriptions` (owner, items, interval, area, preferred time,
  payment method, next date), a daily job that places the order (the same placement function), a
  rule for payment (Chapa has no saved-card charging here, so each run would still need the
  customer to pay or use cash on delivery), notices to customers (no SMS today), skip/pause
  screens, a discount rule, and stronger verification than B (a real one-time code). Not before
  SMS or Telegram messaging exists.

## 17. Questions for you

1. **Verification** (section 7): A (this browser's orders) plus B (number + phone, history cookie),
   as I recommend? Or A only (simplest, nothing new stored), or also plan SMS later?
2. **Search** (section 4): option A (trigram) plus the Amharic-to-Latin spelling function, as I
   recommend? Any other option, or a new dependency?
3. **Saved lists:** B only, as recommended? Sharing by link: skip for now (my pick) or build?
4. **Free delivery:** do you want a threshold per area (my proposal, off until you set it in the
   admin), or only the progress toward the minimum order that exists today?
5. **Substitution:** two choices per line, default "Refund me"? Or default "Replace with similar"?
6. **Gallery:** do you have more than one photo per product? If not, the gallery code waits and I
   only add the table and the admin upload.
7. **Brands:** is a brand filter useful for your catalog (many grocery items have none)? I would
   leave it hidden until at least 2 products have a brand.
8. **Header delivery line:** on every page (my plan), or only on cart, checkout and product pages
   (saves a query on each page and 24 px of header)?
9. **Tour sounds:** how were the existing MP3s made? New steps need 3 new files per language (9 in
   total). If you record them, I add the captions first and leave the sound optional.
10. **Touch size:** DESIGN.md says 48 px; your brief says 44 px. I keep 48 unless you say otherwise.
11. **Milestone 8.5:** what was it, and where is it (no commit exists)? Also, may I commit the
    speech fix first?
12. **JavaScript budget:** if the cart or checkout cannot stay at 153 KB, may I go to 156 KB, or
    should I stop and ask each time (my default)?
