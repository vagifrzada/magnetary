import type { NavIcon } from '../../modules/types';

/** A circle half filled: light on one side, dark on the other. */
export const AppearanceIcon: NavIcon = ({ className }) => (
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
    <circle cx="10" cy="10" r="6.75" />
    <path d="M10 3.25a6.75 6.75 0 0 1 0 13.5Z" fill="currentColor" />
  </svg>
);

/** Two people, side by side. */
export const FamilyIcon: NavIcon = ({ className }) => (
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
    <circle cx="7.5" cy="7" r="2.75" />
    <path d="M2.5 16.5c0-2.75 2.25-4.5 5-4.5s5 1.75 5 4.5" />
    <path d="M12.75 4.5a2.75 2.75 0 0 1 0 5" />
    <path d="M14.5 12.25c1.75.5 3 2 3 4.25" />
  </svg>
);

/** One person: a head over shoulders. */
export const ProfileIcon: NavIcon = ({ className }) => (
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
    <circle cx="10" cy="7" r="3.25" />
    <path d="M3.75 17c0-3.25 2.75-5.25 6.25-5.25s6.25 2 6.25 5.25" />
  </svg>
);

/** A globe: a circle with a meridian and an equator. */
export const RegionIcon: NavIcon = ({ className }) => (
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
    <circle cx="10" cy="10" r="6.75" />
    <path d="M3.25 10h13.5" />
    <path d="M10 3.25c2 2 3 4.25 3 6.75s-1 4.75-3 6.75c-2-2-3-4.25-3-6.75s1-4.75 3-6.75Z" />
  </svg>
);

/** Four tiles in a grid, for the layout of Home. */
export const HomeLayoutIcon: NavIcon = ({ className }) => (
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
    <rect x="3.5" y="3.5" width="5.5" height="7" rx="1.5" />
    <rect x="11" y="3.5" width="5.5" height="4" rx="1.5" />
    <rect x="3.5" y="12.5" width="5.5" height="4" rx="1.5" />
    <rect x="11" y="9.5" width="5.5" height="7" rx="1.5" />
  </svg>
);

/** An arrow leaving a door frame, for Log out. Sized for a pill. */
export function LogOutIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M8 3.5H5a1.5 1.5 0 0 0-1.5 1.5v10A1.5 1.5 0 0 0 5 16.5h3" />
      <path d="M12.5 6.5 16 10l-3.5 3.5" />
      <path d="M16 10H8" />
    </svg>
  );
}
