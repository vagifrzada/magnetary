import type { NavIcon } from '../types';

/** A receipt. */
export const ReceiptIcon: NavIcon = ({ className }) => (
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
    <path d="M4.5 2.5h11v15l-2.75-1.75L10 17.5l-2.75-1.75L4.5 17.5v-15Z" />
    <path d="M7.5 7h5M7.5 10.5h5" />
  </svg>
);
