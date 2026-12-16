// The shopping helper's icons, apart from src/components/ui/icons.tsx: every
// client chunk that uses an icon carries that whole file, so the cart and
// checkout pages would pay for these too (DESIGN.md §8 budget).

const svgProps = {
  xmlns: 'http://www.w3.org/2000/svg',
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
  focusable: 'false',
} as const;

/** The shopping helper's "Talk" button: a microphone. */
export function MicIcon({ className }: { className?: string }) {
  return (
    <svg {...svgProps} className={className}>
      <rect x="9" y="2.5" width="6" height="12" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0" />
      <path d="M12 17.5v4" />
    </svg>
  );
}

/** Stop recording: a square. */
export function StopIcon({ className }: { className?: string }) {
  return (
    <svg {...svgProps} className={className}>
      <rect x="6" y="6" width="12" height="12" rx="1.5" />
    </svg>
  );
}
