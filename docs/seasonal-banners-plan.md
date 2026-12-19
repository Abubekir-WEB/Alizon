# Seasonal banners: plan (approved 17 Dec 2026, built in steps 1–4)

Staff draft a banner for a holiday ("Enkutatash: fresh produce for the new year"), the owner
approves it, and it shows on one place in the shop between its start and end times, in am, om and
en. Nothing about holidays is written in the code: no dates, no "Meskel is in September". The
shop only knows what staff enter.

Touches: **schema** (two tables, one migration), **auth** (two new permissions), **one new
dependency: none** (sharp and Intl's Ethiopic calendar are already here). Not payments, not prices.

## 1. What shoppers see

One banner per place at most, never a carousel, nothing that moves by itself.

| Place | Where | Form |
|---|---|---|
| `home_hero` | Home, under the header, above Best sellers | Full card: title, subtitle, button, optional picture |
| `category_top` | Top of every category page, above the filter bar | Same card, shorter |
| `cart` | Cart page, above the lines | Text strip: title and link, no picture |
| `checkout_side` | Checkout: beside the order summary on wide screens, above it on phones | Text strip, no picture, no button (a link only) |

Cart and checkout get text only: they are where money is decided, so the banner must not push the
total or the main button down, and must add no picture weight there.

Optional line under a banner, when staff set a "deliver by" date: **"Order before Thursday,
evening 11:00 (5 PM) for delivery by Friday."** It is read from the real delivery times for the
shopper's area (the same data as the header's "Next delivery" line): the last time on or before
that date that is still open, with its ordering deadline. With no area chosen it says "Choose your
area at checkout to see the last delivery before the holiday"; with no time left, "No delivery
times are left before Friday." Never a typed promise.

## 2. Design

DESIGN.md wins over everything here; this adds only what banners need.

**The one memorable thing: a woven edge.** Ethiopian *tibeb* (the woven border of a *netela* or
*gabi*) is a band of small repeated geometric shapes along the edge of plain cloth. Each banner
gets that band on its left edge (all three languages read left to right), drawn in
CSS only (`repeating-linear-gradient` diamonds and stripes in the theme's two colors, 12 px wide).
No crosses, crescents or other religious symbols, no people, no flags. Everything else stays quiet:
system fonts, the shop's 8 px radius, no shadow, no gradient wash, no motion.

**Themes: a heritage palette, never the flag colors.** Four new color pairs, added only in
`globals.css` `@theme static` (so `npm test` measures them like every other pair). None is green,
yellow or red, so a banner never reads as the flag and never looks like a button, a discount badge
or an error.

| Theme | Fill | Text on it | Woven edge | Contrast | From |
|---|---|---|---|---|---|
| `coffee` | `#4B2E20` | white | teff + coffee | 12.27 | roasted *bunna* |
| `indigo` | `#2F3B6E` | white | sky + indigo | 10.65 | indigo thread of *tibeb* |
| `teff` | `#EBDFC6` | `text` | coffee + teff | 12.93 | teff flour, basket straw |
| `sky` | `#DCE7EF` | `text` | indigo + sky | 13.59 | highland morning sky |

The button on a banner is an outline button in the theme's text color (never a second filled
button next to the page's own main action; DESIGN.md §4).

**Layout (phone, 390 px):** text left-aligned, title up to 2 lines (`text-xl`, semibold), subtitle
up to 2 lines, the button full width. The picture, when there is one, sits on the right at a fixed
4:3 box (112 × 84 px), so nothing moves when it arrives. Wide screens: same card, picture larger.

```
home_hero, phone                        cart / checkout strip, phone
┌─┬─────────────────────────────────┐   ┌─┬───────────────────────────────┐
│▚│ Enkutatash: fresh for    ┌─────┐│   │▚│ Meskel delivery: order early  │
│▞│ the new year             │ pic ││   │▞│ See holiday groceries         │
│▚│ Vegetables, spices and   │ 4:3 ││   └─┴───────────────────────────────┘
│▞│ coffee for the holiday   └─────┘│
│▚│ ┌───────────────────────────────┐│
│▞│ │  See holiday groceries        ││   (outline button, 48 px tall)
│▚│ └───────────────────────────────┘│
│▞│ Order before Thu, evening 11:00  │   (real delivery times; optional)
│▚│ (5 PM) for delivery by Friday.   │
└─┴──────────────────────────────────┘
 ↑ woven tibeb edge, CSS only
```

**Speed:** server-rendered, no client JavaScript on shop pages, no web font. The picture is WebP in
three widths (`srcset`, `sizes`), `loading="lazy"`, `decoding="async"`, with width and height set;
the title text, not the picture, is the largest element at the top of the page. Budget: picture
≤ 40 KB at the phone width (checked when it is uploaded), the page's script size unchanged.

**Accessibility:** the banner is a `<section>` named by its title; the button says where it goes
("See holiday groceries", never "Click here"); the picture has its own alt text per language
(empty alt allowed when it is decoration, by a tick box); the woven edge is `aria-hidden`; focus
ring as everywhere; no animation at all, so reduced motion needs nothing more. Works at 200% zoom
(text wraps, picture box shrinks).

## 3. Data (migration `0012_seasonal_banners.sql`)

`banners`
| Column | Notes |
|---|---|
| `id` | identity |
| `occasion` | enum: `enkutatash`, `meskel`, `genna`, `fasika`, `eid_al_fitr`, `eid_al_adha`, `mawlid`, `ramadan`, `irreecha`, `fasting_season`, `custom`. A label only; nothing in the code attaches a date to it. |
| `status` | enum: `draft`, `scheduled`, `archived` (see below why not `live`/`ended`) |
| `starts_at`, `ends_at` | `timestamptz` (UTC); typed and shown in Addis Ababa time; check `ends_at > starts_at` |
| `override` | enum: `none`, `force_on`, `force_off` |
| `placement` | enum: `home_hero`, `category_top`, `cart`, `checkout_side` |
| `priority` | integer 0–100, higher wins |
| `link_kind`, `link_value` | `category` + slug, `product` + id, or `collection` + a `/products` filter address (§6) |
| `theme` | enum: `coffee`, `indigo`, `teff`, `sky` |
| `image_key` | null, or a key of three WebP files |
| `deliver_by` | `date` (Addis Ababa), null: no delivery line |
| `created_by`, `updated_by`, `approved_by` | admin ids; `approved_at` |
| `created_at`, `updated_at` | |

`banner_translations` (`banner_id`, `locale`) → `title` (≤ 60), `subtitle` (≤ 120, optional),
`button_text` (≤ 24), `image_alt` (≤ 120), `needs_review` (boolean, shown as "needs native review"
in the admin, like the `_review` marks in the message files).

**Status shown in the admin** (all five from the brief), worked out from the stored status, the
override and the clock, so no job has to flip anything and a banner can't stay "live" after its end
because a job didn't run:
- `draft`: not approved yet (also after any edit of an approved banner: it needs approving again).
- `scheduled`: approved, starts later. `live`: approved and showing now. `ended`: approved, end passed.
- `archived`: put away by staff; never shown, kept for "copy to next year" and the audit log.

## 4. Who does what (no new role)

The shop has two roles, `owner` and `staff`. The brief's "editor" is `staff` here:
- `banners.edit` (staff and owner): create, edit, add a picture, preview, ask for approval, archive.
- `banners.approve` (owner only): approve, send back with a note, force on, force off.
- The owner may approve their own draft (a one-owner shop). Every change, approval, override and
  archive writes an audit entry (who, what, before/after, when), like products.
- An edit to an approved banner puts it back to `draft` and takes it off the shop until approved again.

## 5. Showing the right banner, and hiding it on time

For a place: approved banners that are `force_on`, or within `starts_at ≤ now < ends_at` and not
`force_off`. The winner: `force_on` first, then the highest priority, then the latest start. One
only. The admin warns when two approved banners overlap in the same place ("Meskel banner will be
hidden from Sept 27 to 28 by Genna banner, priority 50").

The shop pages stay static and cached: the banners of a place are read once and cached with a
lifetime that ends at the **next start or end time** among them (Next 16 `cacheLife` with a
computed profile), and every admin change expires that cache at once. So a banner appears and
disappears on time to within about a minute, without a database read per visit. The delivery line
under it reads the area cookie and the clock, so it is a small `<Suspense>` part with a one-line
placeholder of the same height (like the header's "Next delivery" line).

**Missing translation:** English is required to ask for approval. If `am` or `om` text is empty,
that language shows the English text, marked `lang="en"` so screen readers say it right.

## 6. Admin pages

- `/admin/banners`: list by place, with the five statuses, both dates, priority, overlap warnings.
- `/admin/banners/new` and `/admin/banners/[id]`: one form, one column, plain form posts (works before
  the scripts load, like every admin form):
  - occasion, place, priority, theme, link (category or product picked from lists; collection = a
    `/products` address such as `/products?organic=1&sort=best`, checked by the shop's own filter
    rules, so no new "collections" table);
  - start and end: `datetime-local` in Addis Ababa time. **Under each, the same moment in both
    calendars**, on two lines: "Friday, 11 September 2026, 6:00 AM" and "ዓርብ መስከረም 1 2019,
    morning 12:00" (Ethiopian clock), updated as staff type (a small admin-only script using the browser's Ethiopic
    calendar; without it, shown after saving);
  - deliver-by date (optional), picture (JPEG, PNG or WebP up to 4 MB; turned into WebP at 480, 960
    and 1440 px; refused if the 480 px file is over 40 KB after compression), per-language text with
    a "needs native review" tick box each;
  - a live preview in each language (server-rendered, the real component).
- **Moon-sighted occasions** (`eid_al_fitr`, `eid_al_adha`, `mawlid`, `ramadan`): the form says
  "Enter the dates after the official announcement" and they never get a suggested date.
- **"Copy to next year"** (on an archived or ended banner, for `enkutatash`, `meskel`, `genna` only):
  makes a new draft with the same text and the **same Ethiopian calendar day** next year (worked
  out with Intl's Ethiopic calendar, so a leap year moves it: Meskerem 1 is 11 Sept 2026 but
  12 Sept 2027). Staff check it and ask for approval as usual. No date is written in the code: the
  suggestion only repeats what staff approved last year.

## 7. Seed examples (dev database only, never production)

Three drafts (`enkutatash` on `home_hero`, `meskel` on `category_top`, `fasting_season` on `cart`),
dates left for staff, English placeholder text, `am`/`om` text marked "needs native review", no
picture (the woven edge alone), no religious symbol, no person.

## 8. Tests

- Vitest (pure): choosing the banner of a place at the exact start (shown), one millisecond before
  (not), at the exact end (not), across midnight in Addis Ababa vs UTC (a banner from 00:00 Addis =
  21:00 UTC the day before); `force_on` outside the dates, `force_off` inside; priority and tie
  rules (one per place); the next change time used for the cache; the English fallback per field;
  Ethiopian ↔ Gregorian for "copy to next year" across a leap year; the collection address check.
- Vitest (test database): staff draft, owner approve, staff can't approve or override, an edit
  un-approves, archive hides, every change in the audit log, the picture size limit, bad links
  refused.
- Playwright at 390×844 in am, om, en: the owner approves a banner, it shows on home, a category,
  the cart and checkout, no sideways scroll, tap targets ≥ 48 px, the delivery line from real
  times, a missing Oromo text shows English, staff can't see Approve; script budget on every page
  unchanged.

## 9. Order of work (report after each)

1. Schema, migration, permissions, server functions (choose, approve, audit), unit and database tests.
2. Admin list and form, dates in both calendars, picture upload, preview, copy to next year.
3. Shop: the four places, caching, the delivery line, the palette tokens and their contrast test.
4. Seeds, Playwright, DESIGN.md (palette and banner rules), CLAUDE.md, full run.

## 10. Risks

- **Hiding "within about a minute"**, not to the second: the page stays static. If you need the
  exact second, every page with a banner place makes one cached read per visit instead (a small
  `<Suspense>` part); say so and I'll do that.
- **A wrong date is a public mistake on a religious holiday.** Approval by the owner, both calendars
  shown, and no automatic dates are the guard; the shop still depends on staff typing the right day.
- **Ethiopic calendar in browsers:** the live calendar line in the admin needs a browser with the
  Ethiopic calendar (Chrome and Firefox have it); without it, the line appears after saving.
- Text written by staff in `am`/`om` is not checked by a native speaker unless they untick
  "needs native review"; the admin shows the mark until then.

## 11. Questions for you

1. **Editor role:** use the existing `staff` role with a new `banners.edit` permission (my pick), or
   add a separate `editor` role (schema and account screens change)?
2. **Status:** store `draft`/`scheduled`/`archived` and work out `live`/`ended` from the clock (my
   pick), or store all five and update them with the 15-minute job (can be up to 15 min wrong)?
3. **Palette:** are `coffee`, `indigo`, `teff` and `sky` right for the client, or do they have
   heritage colors of their own?
4. **Checkout:** a text strip beside/above the order summary (my pick), or no banner on checkout at all?
5. **Collection links:** a `/products` filter address (my pick), or do you want named collections
   (a new table and admin page)?
6. **Owner approving their own banner:** allowed (my pick) or a second person required?

## 12. Decisions (approved 17 Dec 2026)

1. Staff draft with `banners.edit`; no new role. 2. Stored statuses: draft, scheduled, archived;
live and ended come from the clock. 3. Palette: coffee, indigo, teff, sky. 4. Checkout: a text strip
above the order summary. 5. Collection links: `/products` filters (`collectionQuery()` in
`src/lib/product-filters.ts`), no collections table. 6. The owner may approve their own banner; the
approval is audited like every other change.

## 13. Cache check before step 3 (17 Dec 2026)

A throwaway Next 16.4.6 app (deleted afterwards) cached a banner with `'use cache'`, `cacheTag` and
`cacheLife({ stale: 30, revalidate: secs, expire: secs + 1 })`, where `secs` runs to the next start
or end. Production build, page requested every 5 seconds:
- With the next change more than 5 minutes away the page built fully static (`○`, the build listed
  revalidate and expire as ≈8m). Under 5 minutes the banner became a cached part filled in at
  request time (`◐`), the rest of the page still static. Both behaved the same.
- Start: the first request after the start time (4 s later) showed the banner.
- End: one request 0.4 s after the end still got the old page (served while Next rebuilt it); the
  next one, 5 s later, had none. The gap is at most the 1 s between `revalidate` and `expire`
  (Next requires expire > revalidate).
- An admin change (`revalidateTag(tag, { expire: 0 })`) rebuilt it on the next request.
- Reads: 4 for 172 page views (build, admin change, start, end); no read per visit.
- Not covered: a phone that prefetched a page keeps it up to `stale` (30 s) before asking again, so
  a shopper may see a banner up to about 30 s past its end. Step 3 keeps `stale` at 30 s.

## 14. Step 3 notes (18 Dec 2026)

- **Five-minute floor.** The category pages are fully static (`ensureStatic = 'navigation'`), and Next
  refuses a cached part there whose `expire` is under 5 minutes. So `bannerCacheLife()`
  (`src/lib/banners.ts`) uses `expire = max(seconds to the next change + 1, 300)`. With the next
  change more than 5 minutes away nothing changes from §13. With it closer (two changes within
  5 minutes of each other, or an admin change just before a start or end), one visit soon after the
  change may still get the copy from before while Next rebuilds the page.
- **Refresh per place, and only what the shop can see.** Admin changes return `shopPlace`: the place
  of a banner that was or now is approved. Drafts never show, so saving one refreshes nothing; an
  approval refreshes only its place's pages (cache tag `banners-<place>`). Refreshing every shop page
  for each draft made all pages rebuild at once, which this PC's slow database connections
  could not take.
- **Holiday delivery line**: home, cart and checkout only. The category pages are fully static and
  can't read the area cookie. The line shows only while the holiday day is within the 7 days the
  checkout shows: "order before" the closing time of the last delivery time on or before that day.
