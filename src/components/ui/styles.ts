// Shared class lists for the button roles and form fields (DESIGN.md §4-5):
// one filled main button per screen, outline for secondary actions, text links
// for tertiary ones. Every target is at least 48px tall.

/** Main action: filled, white text. Only one per screen. */
export const primaryButton =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-card bg-primary px-4 font-semibold text-white hover:bg-primary-dark active:bg-primary-dark aria-disabled:cursor-wait';

/** Secondary action: outline. */
export const outlineButton =
  'inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-card border-2 border-primary bg-surface px-3 font-semibold text-primary hover:bg-background active:border-primary-dark active:text-primary-dark aria-disabled:cursor-wait';

/** An action that can't be undone (cancel an order): outline in the error color. */
export const dangerButton =
  'inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-card border-2 border-error bg-surface px-3 font-semibold text-error hover:bg-background active:bg-background aria-disabled:cursor-wait';

/** Tertiary action or a link in text. */
export const textLink =
  'inline-flex min-h-12 min-w-12 items-center justify-center text-primary underline underline-offset-4 hover:text-primary-dark active:text-primary-dark';

/**
 * Square − / + button of a quantity stepper. Turned off (e.g. − at 1), it
 * stays visible in sunlight: grey instead of green, on the page background.
 */
export const stepperButton =
  'inline-flex size-12 shrink-0 items-center justify-center rounded-card border-2 border-primary bg-surface text-primary hover:bg-background active:border-primary-dark active:text-primary-dark disabled:cursor-not-allowed disabled:border-text-muted disabled:bg-background disabled:text-text-muted';

/** Text inputs and text areas: a text-muted border, visible in sunlight (DESIGN.md §3). */
export const inputField =
  'min-h-12 w-full rounded-card border border-text-muted bg-surface px-3 py-2 text-text placeholder:text-text-muted aria-[invalid=true]:border-2 aria-[invalid=true]:border-error';

/** The bar at the bottom of product, cart and checkout pages with the main action (DESIGN.md §5). */
export const stickyBar =
  'sticky bottom-0 z-10 -mx-4 mt-6 border-t border-border bg-surface px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]';
