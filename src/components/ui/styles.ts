// Shared class lists for the button roles and form fields (DESIGN.md §4-5):
// one filled main button per screen, outline for secondary actions, text links
// for tertiary ones. Every target is at least 48px tall.

/** Main action: filled, white text. Only one per screen. */
export const primaryButton =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-md bg-primary px-4 font-semibold text-white hover:bg-primary-container active:bg-primary-container aria-disabled:cursor-wait';

/** Secondary action: outline. */
export const outlineButton =
  'inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-md border-2 border-primary bg-surface px-3 font-semibold text-primary hover:bg-surface-container-low active:border-primary-container active:text-primary-container aria-disabled:cursor-wait';

/** An action that can't be undone (cancel an order): outline in the error color. */
export const dangerButton =
  'inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-md border-2 border-error bg-surface px-3 font-semibold text-error hover:bg-surface-container-low active:bg-surface-container-low aria-disabled:cursor-wait';

/** Tertiary action or a link in text. */
export const textLink =
  'inline-flex min-h-12 min-w-12 items-center justify-center text-primary underline underline-offset-4 hover:text-primary-container active:text-primary-container';

/**
 * Square − / + button of a quantity stepper. Turned off (e.g. − at 1), it
 * stays visible in sunlight: grey instead of green, on the page background.
 */
export const stepperButton =
  'inline-flex size-12 shrink-0 items-center justify-center rounded-md border-2 border-primary bg-surface text-primary hover:bg-surface-container-low active:border-primary-container active:text-primary-container disabled:cursor-not-allowed disabled:border-outline disabled:bg-surface-container-low disabled:text-on-surface-variant';

/** Text inputs and text areas: a text-muted border, visible in sunlight (DESIGN.md §3). */
export const inputField =
  'min-h-12 w-full rounded-md border border-outline bg-surface px-3 py-2 text-on-surface placeholder:text-on-surface-variant aria-[invalid=true]:border-2 aria-[invalid=true]:border-error';

/** The bar at the bottom of product, cart and checkout pages with the main action (DESIGN.md §5). */
export const stickyBar =
  'sticky bottom-0 z-10 -mx-4 mt-6 border-t border-outline-variant bg-surface px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]';

// Stitch button variants (docs/stitch-home-step1.md §2): pills. Stitch's 36–40 px controls are
// 44 px here (min-h-11, the approved minimum). Pressing shrinks them a little, unless the shopper
// asked for less motion.

/** Filled main action (cart bar Checkout, hero Start shopping). */
export const pillPrimary =
  'inline-flex min-h-11 items-center justify-center gap-gutter-xs rounded-full bg-primary px-gutter-xl py-gutter-sm font-label text-label-lg text-on-primary shadow-sm transition duration-state-change hover:bg-primary-container motion-safe:active:scale-[0.97] aria-disabled:cursor-wait';

/** Outlined; fills on hover (the phone card's Add to cart). */
export const pillOutline =
  'inline-flex min-h-11 items-center justify-center gap-gutter-xs rounded-full border border-primary bg-surface-container-lowest px-gutter-md font-label text-label-md text-primary transition duration-state-change hover:bg-primary hover:text-on-primary motion-safe:active:scale-[0.97] aria-disabled:cursor-wait';

/** Light green; fills on hover (the desktop card's Add, "All categories"). */
export const pillTonal =
  'inline-flex min-h-11 items-center justify-center gap-gutter-xs rounded-full bg-secondary-container px-gutter-md font-label text-label-md text-primary transition-colors duration-state-change hover:bg-primary hover:text-on-primary aria-disabled:cursor-wait';

/** Yellow (the desktop hero's button). */
export const pillAccent =
  'inline-flex min-h-12 items-center justify-center gap-gutter-sm rounded-full bg-accent px-gutter-xl font-label text-label-lg text-on-accent transition-colors duration-state-change hover:bg-tertiary-container';

/** Small rounded label on a card (the Save badge). */
export const badge = 'inline-block rounded-full px-gutter-sm py-0.5 font-label text-label-sm';
