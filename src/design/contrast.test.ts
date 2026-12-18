import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Reads the palette from its single source of truth (src/app/globals.css) and
// checks every text/background pair that DESIGN.md §3 allows. If someone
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

// [foreground, background, minimum ratio, where it is used]
const allowedPairs: [string, string, number, string][] = [
  ['text', 'background', BODY_TEXT, 'body text'],
  ['text', 'surface', BODY_TEXT, 'body text on cards'],
  ['text-muted', 'background', BODY_TEXT, 'secondary text'],
  ['text-muted', 'surface', BODY_TEXT, 'secondary text on cards'],
  ['primary', 'background', BODY_TEXT, 'links'],
  ['primary', 'surface', BODY_TEXT, 'links on cards'],
  ['primary-dark', 'background', BODY_TEXT, 'headings, pressed links'],
  ['error', 'background', BODY_TEXT, 'error messages'],
  ['error', 'surface', BODY_TEXT, 'error messages in forms'],
  ['white', 'primary', BODY_TEXT, 'main buttons'],
  ['white', 'primary-dark', BODY_TEXT, 'pressed buttons, header'],
  ['white', 'error', BODY_TEXT, 'error banners'],
  ['text', 'accent', BODY_TEXT, 'badges and highlights'],
  ['text', 'success', BODY_TEXT, 'success banners'],
  ['success', 'background', NON_TEXT, 'success icons and large text'],
  ['success', 'surface', NON_TEXT, 'success icons on cards'],
  ['text-muted', 'surface', NON_TEXT, 'form input borders'],
  ['primary-dark', 'background', NON_TEXT, 'focus ring'],
  // Seasonal banners: text, the outline button and the focus ring are all in the text color.
  ['white', 'coffee', BODY_TEXT, 'coffee banner'],
  ['white', 'indigo', BODY_TEXT, 'indigo banner'],
  ['text', 'teff', BODY_TEXT, 'teff banner'],
  ['text', 'sky', BODY_TEXT, 'sky banner'],
];

describe('palette contrast (WCAG AA)', () => {
  it.each(allowedPairs)('%s on %s ≥ %s (%s)', (fg, bg, min) => {
    expect(colors[fg], `--color-${fg} is not defined`).toBeDefined();
    expect(colors[bg], `--color-${bg} is not defined`).toBeDefined();
    expect(contrast(colors[fg], colors[bg])).toBeGreaterThanOrEqual(min);
  });
});
