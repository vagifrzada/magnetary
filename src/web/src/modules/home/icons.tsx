import type { NavIcon } from '../types';

/** A house. */
export const HomeIcon: NavIcon = ({ className }) => (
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
    <path d="M3 9.5 10 3.5l7 6" />
    <path d="M5 8.5V16h10V8.5" />
    <path d="M8.5 16v-4h3v4" />
  </svg>
);
