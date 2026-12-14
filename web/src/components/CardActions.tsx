import type { ReactNode } from 'react';

/**
 * The round icon buttons at a card's top right: Edit (pencil) and Delete (trash), or Archive where a thing is only
 * archived. They sit above a card's stretched link (`relative z-10`), so a click on one never opens the card, and keep
 * the 44 px tap target.
 */
export const CARD_ICON_BUTTON_CLASS =
  'relative z-10 grid size-11 shrink-0 place-items-center rounded-full text-ink/72 outline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-teal active:bg-teal/10 disabled:opacity-60';

/** The same on a dark card (teal, night), whose ink would vanish: light icons and a light focus ring. */
export const CARD_ICON_BUTTON_DARK_CLASS =
  'relative z-10 grid size-11 shrink-0 place-items-center rounded-full text-white/80 outline-offset-2 hover:text-white focus-visible:outline-2 focus-visible:outline-white active:bg-white/15 disabled:opacity-60';

/** Where the buttons go: the card's top right corner, pulled into its padding so the icons line up with the title. */
export const CARD_ACTIONS_CLASS = '-mt-2.5 -mr-2.5 flex shrink-0';

type CardIconButtonProps = {
  label: string;
  /** `dark` on a teal or night card. */
  tone?: 'light' | 'dark';
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
};

export function CardIconButton({ label, tone = 'light', onClick, disabled, children }: CardIconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={tone === 'dark' ? CARD_ICON_BUTTON_DARK_CLASS : CARD_ICON_BUTTON_CLASS}
    >
      {children}
    </button>
  );
}

function Glyph({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className="size-5">
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function PencilIcon() {
  return <Glyph d="M12.5 4.5l3 3L8 15H5v-3l7.5-7.5zM11 6l3 3" />;
}

export function TrashIcon() {
  return <Glyph d="M4.5 6h11M8 6V4.5h4V6m-6.5 0 .8 9.5h7.4L14.5 6" />;
}

/** A box with a lid: archive, for things that are put away rather than deleted. */
export function ArchiveIcon() {
  return <Glyph d="M3.5 4.5h13v3h-13zM5 7.5V15.5h10V7.5M8.5 10.5h3" />;
}

/** An arrow turning back: restore something archived. */
export function RestoreIcon() {
  return <Glyph d="M5 8.5h7.5a3.5 3.5 0 0 1 0 7H9M5 8.5 8 5.5M5 8.5l3 3" />;
}
