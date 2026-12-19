import { type IconProps, svgProps } from './svg';

export function MinusIcon({ className }: IconProps) {
  return (
    <svg {...svgProps} className={className}>
      <path d="M200-440v-80h560v80H200Z" />
    </svg>
  );
}
