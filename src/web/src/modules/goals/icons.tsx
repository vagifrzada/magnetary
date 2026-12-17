import type { NavIcon } from '../types';

/** A flag on a pole. */
export const GoalsIcon: NavIcon = ({ className }) => (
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
    <path d="M5 17.5V3" />
    <path d="M5 4h9.5l-2.25 3.75L14.5 11.5H5" />
  </svg>
);
