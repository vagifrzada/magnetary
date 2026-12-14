/**
 * The Magnetary mark: a horseshoe magnet pulling up a coin. Drawn from the theme tokens, so it follows dark mode (the
 * magnet is teal, lighter in dark mode); `docs/brand/` keeps the fixed-color files and `web/public/` the favicon.
 */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
      <path d="M17 37V40A15 15 0 0 0 47 40V37" strokeWidth={12} className="stroke-teal" />
      <path d="M17 26L17 34" strokeWidth={12} className="stroke-blush-deep" />
      <path d="M47 26L47 34" strokeWidth={12} className="stroke-lilac-deep" />
      <circle cx={32} cy={13} r={10} className="fill-coin" />
      <circle cx={32} cy={13} r={5} strokeWidth={2.6} className="stroke-butter-deep" />
    </svg>
  );
}
