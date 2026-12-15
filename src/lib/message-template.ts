// Message templates (Milestone 6): plain text with a fixed set of
// placeholders like {order_number}. Rendering only swaps known names for
// their values, so a template can't run code or read anything else.

/** The placeholders an owner may use in a customer message. */
export const TEMPLATE_PLACEHOLDERS = ['order_number', 'total', 'delivery_time', 'tracking_link', 'store_phone'] as const;
export type TemplatePlaceholder = (typeof TEMPLATE_PLACEHOLDERS)[number];

export const TEMPLATE_MAX_LENGTH = 1000;

const PLACEHOLDER = /\{([^{}]*)\}/g;

export type TemplateProblem = { kind: 'empty' } | { kind: 'too_long' } | { kind: 'unknown_placeholder'; name: string };

/** Why a template can't be saved, or null when it can. */
export function templateProblem(body: string): TemplateProblem | null {
  if (body.trim() === '') return { kind: 'empty' };
  if (body.length > TEMPLATE_MAX_LENGTH) return { kind: 'too_long' };
  for (const [, name] of body.matchAll(PLACEHOLDER)) {
    if (!(TEMPLATE_PLACEHOLDERS as readonly string[]).includes(name)) return { kind: 'unknown_placeholder', name };
  }
  return null;
}

/** The template with each {name} replaced by its value; names without a value become empty. */
export function renderTemplate(body: string, values: Readonly<Record<string, string>>): string {
  return body
    .replace(PLACEHOLDER, (_match, name: string) => (Object.hasOwn(values, name) ? values[name] : ''))
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}
