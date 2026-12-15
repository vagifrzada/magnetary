import type { NavIcon } from '../types';

const STROKE = {
  width: 20,
  height: 20,
  viewBox: '0 0 20 20',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

/** A wallet, for Accounts. */
export const AccountsIcon: NavIcon = ({ className }) => (
  <svg {...STROKE} className={className}>
    <path d="M14.5 6.5v-1a1 1 0 0 0-1-1h-8A1.5 1.5 0 0 0 4 6v8.5A1.5 1.5 0 0 0 5.5 16H15a1 1 0 0 0 1-1V7.5a1 1 0 0 0-1-1H5.5" />
    <circle cx="12.75" cy="11.25" r="1" fill="currentColor" stroke="none" />
  </svg>
);

/** Two arrows passing each other, for Transactions. */
export const TransactionsIcon: NavIcon = ({ className }) => (
  <svg {...STROKE} className={className}>
    <path d="M4 7h11.5M12.5 4l3 3-3 3" />
    <path d="M16 13H4.5M7.5 10l-3 3 3 3" />
  </svg>
);

/** Two sliders, for Settings. */
export const SettingsIcon: NavIcon = ({ className }) => (
  <svg {...STROKE} className={className}>
    <path d="M4 6.5h5M13.5 6.5H16M4 13.5h2.5M11 13.5h5" />
    <circle cx="11.25" cy="6.5" r="2" />
    <circle cx="8.75" cy="13.5" r="2" />
  </svg>
);
