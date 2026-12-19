import { type IconProps, svgProps } from './svg';

/** "See all" after a section heading; Checkout on the home cart bar. */
export function ArrowForwardIcon({ className }: IconProps) {
  return (
    <svg {...svgProps} className={className}>
      <path d="M647-440H160v-80h487L423-744l57-56 320 320-320 320-57-56 224-224Z" />
    </svg>
  );
}
