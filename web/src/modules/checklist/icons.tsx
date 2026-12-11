import type { NavIcon } from '../types';

/** A ticked box. */
export const TickedBoxIcon: NavIcon = ({ className }) => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
  >
    <rect x="3" y="3" width="14" height="14" rx="4" />
    <path d="m6.75 10.25 2.25 2.25 4.25-4.75" />
  </svg>
);
