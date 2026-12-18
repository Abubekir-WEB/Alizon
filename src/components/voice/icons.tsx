// The shopping helper's icons, apart from src/components/ui/icons.tsx: every
// client chunk that uses an icon carries that whole file, so the cart and
// checkout pages would pay for these too (DESIGN.md §8 budget).

// Material Symbols Outlined, like src/components/ui/icons.tsx.
const svgProps = {
  xmlns: 'http://www.w3.org/2000/svg',
  viewBox: '0 -960 960 960',
  fill: 'currentColor',
  'aria-hidden': true,
  focusable: 'false',
} as const;

/** The shopping helper's "Talk" button: a microphone. */
export function MicIcon({ className }: { className?: string }) {
  return (
    <svg {...svgProps} className={className}>
      <path d="M395-435q-35-35-35-85v-240q0-50 35-85t85-35q50 0 85 35t35 85v240q0 50-35 85t-85 35q-50 0-85-35Zm85-205Zm-40 520v-123q-104-14-172-93t-68-184h80q0 83 58.5 141.5T480-320q83 0 141.5-58.5T680-520h80q0 105-68 184t-172 93v123h-80Zm68.5-371.5Q520-503 520-520v-240q0-17-11.5-28.5T480-800q-17 0-28.5 11.5T440-760v240q0 17 11.5 28.5T480-480q17 0 28.5-11.5Z" />
    </svg>
  );
}

/** Stop recording: a square. */
export function StopIcon({ className }: { className?: string }) {
  return (
    <svg {...svgProps} className={className}>
      <path d="M320-640v320-320Zm-80 400v-480h480v480H240Zm80-80h320v-320H320v320Z" />
    </svg>
  );
}
