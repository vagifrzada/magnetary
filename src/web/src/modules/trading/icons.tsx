import type { NavIcon } from '../types';

/** Three candles of a price chart. */
export const TradingIcon: NavIcon = ({ className }) => (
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
    <path d="M4.5 6v2M4.5 14v2.5M10 3.5v2M10 11.5V14M15.5 5v2.5M15.5 13v2" />
    <rect x="3" y="8" width="3" height="6" rx="0.8" />
    <rect x="8.5" y="5.5" width="3" height="6" rx="0.8" />
    <rect x="14" y="7.5" width="3" height="5.5" rx="0.8" />
  </svg>
);
