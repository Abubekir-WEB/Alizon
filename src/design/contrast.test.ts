import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Reads the palette from its single source of truth (src/app/globals.css) and
// checks every text/background pair the design uses. If someone
// changes a color and breaks WCAG AA contrast, this test fails.
const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
const colors: Record<string, string> = Object.fromEntries(
  [...css.matchAll(/--color-([a-z-]+):\s*(#[0-9a-f]{6})\b/gi)].map(([, name, hex]) => [name, hex]),
);

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const BODY_TEXT = 4.5; // WCAG AA, normal-size text
const NON_TEXT = 3; // WCAG AA, large text, icons, input borders, focus ring

// [foreground, background, minimum ratio, where it is used]: every pair in the Stitch screens
// (docs/stitch-design-plan.md §4) plus the seasonal banners.
const allowedPairs: [string, string, number, string][] = [
  ['on-surface', 'surface', BODY_TEXT, 'body text'],
  ['on-surface', 'surface-container-low', BODY_TEXT, 'body text on light fills'],
  ['on-surface', 'surface-container', BODY_TEXT, 'body text on chips'],
  ['on-surface-variant', 'surface', BODY_TEXT, 'secondary text'],
  ['on-surface-variant', 'surface-container-low', BODY_TEXT, 'secondary text on light fills'],
  ['on-surface-variant', 'surface-container', BODY_TEXT, 'secondary text on chips'],
  ['on-surface-variant', 'secondary-container', BODY_TEXT, 'secondary text on green fills'],
  ['on-primary', 'primary', BODY_TEXT, 'main buttons'],
  ['on-primary', 'primary-container', BODY_TEXT, 'main buttons, hover and pressed'],
  ['white', 'primary', BODY_TEXT, 'main buttons'],
  ['white', 'primary-container', BODY_TEXT, 'pressed buttons'],
  ['primary', 'surface', BODY_TEXT, 'links, prices'],
  ['primary', 'surface-container-low', BODY_TEXT, 'links on light fills'],
  ['primary', 'secondary-container', BODY_TEXT, 'Add buttons, chips'],
  ['primary-container', 'surface', BODY_TEXT, 'pressed links'],
  ['on-secondary-container', 'secondary-container', BODY_TEXT, 'green notices'],
  ['on-tertiary-container', 'tertiary-container', BODY_TEXT, 'amber notices'],
  ['tertiary', 'tertiary-container', BODY_TEXT, 'amber text on amber fills'],
  ['tertiary', 'surface', BODY_TEXT, 'amber text'],
  ['error', 'surface', BODY_TEXT, 'error messages'],
  ['error', 'surface-container-low', BODY_TEXT, 'error messages on light fills'],
  ['on-error', 'error', BODY_TEXT, 'error buttons and badges'],
  ['white', 'error', BODY_TEXT, 'error banners'],
  ['on-error-container', 'error-container', BODY_TEXT, 'error notices'],
  ['error', 'error-container', BODY_TEXT, 'error icon and Undo on error notices'],
  ['on-accent', 'accent', BODY_TEXT, 'highlights and badges'],
  ['on-surface', 'accent', BODY_TEXT, 'badges'],
  ['white', 'inverse-surface', BODY_TEXT, 'dark toasts, text on the hero'],
  ['inverse-on-surface', 'inverse-surface', BODY_TEXT, 'dark toasts'],
  ['outline', 'surface', NON_TEXT, 'form-control borders'],
  ['outline', 'surface-container-low', NON_TEXT, 'form-control borders on light fills'],
  ['primary', 'surface', NON_TEXT, 'focus ring'],
  ['accent', 'inverse-surface', NON_TEXT, 'focus ring on the dark hero'],
  // Seasonal banners: text, the outline button and the focus ring are all in the text color.
  ['white', 'coffee', BODY_TEXT, 'coffee banner'],
  ['white', 'indigo', BODY_TEXT, 'indigo banner'],
  ['on-surface', 'teff', BODY_TEXT, 'teff banner'],
  ['on-surface', 'sky', BODY_TEXT, 'sky banner'],
];

describe('palette contrast (WCAG AA)', () => {
  it.each(allowedPairs)('%s on %s ≥ %s (%s)', (fg, bg, min) => {
    expect(colors[fg], `--color-${fg} is not defined`).toBeDefined();
    expect(colors[bg], `--color-${bg} is not defined`).toBeDefined();
    expect(contrast(colors[fg], colors[bg])).toBeGreaterThanOrEqual(min);
  });
});
