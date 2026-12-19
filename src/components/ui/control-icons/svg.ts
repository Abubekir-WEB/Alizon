// The icons Client Components use, one file each: Turbopack copies a whole module into every
// client chunk that imports from it, so one shared file put all 8 drawings into the cart, checkout
// and order-lookup chunks (DESIGN.md §8 budget). Material Symbols Outlined, like ui/icons.tsx.

export type IconProps = { className?: string };

export const svgProps = {
  xmlns: 'http://www.w3.org/2000/svg',
  viewBox: '0 -960 960 960',
  fill: 'currentColor',
  'aria-hidden': true,
  focusable: 'false',
} as const;
