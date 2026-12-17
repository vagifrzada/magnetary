import { NATIVE_TOKEN, type TokenView } from '@magnetary/shared';
import { useState } from 'react';

const SIZE = 'size-9 shrink-0 rounded-full';

/** SOL's mark: three slanted bars on black. Drawn here, so the native coin needs no image from anywhere. */
function SolanaMark() {
  return (
    <svg viewBox="0 0 36 36" aria-hidden="true" className={SIZE}>
      <defs>
        <linearGradient id="sol-mark" x1="8" y1="28" x2="28" y2="8" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#9945FF" />
          <stop offset="1" stopColor="#14F195" />
        </linearGradient>
      </defs>
      <circle cx="18" cy="18" r="18" fill="#000" />
      <g fill="url(#sol-mark)">
        <path d="M12.2 22.6h13.6l-2.4 2.6H9.8z" />
        <path d="M12.2 10.8h13.6l-2.4 2.6H9.8z" />
        <path d="M23.4 16.7H9.8l2.4 2.6h13.6z" />
      </g>
    </svg>
  );
}

/** ETH's mark: the diamond on its blue. */
function EthereumMark() {
  return (
    <svg viewBox="0 0 36 36" aria-hidden="true" className={SIZE}>
      <circle cx="18" cy="18" r="18" fill="#627EEA" />
      <path fill="#fff" fillOpacity=".6" d="M18 6.5v8.5l7.2 3.2z" />
      <path fill="#fff" d="M18 6.5 10.8 18.2l7.2-3.2z" />
      <path fill="#fff" fillOpacity=".6" d="M18 23.7v5.8l7.2-10z" />
      <path fill="#fff" d="M18 29.5v-5.8l-7.2-4.2z" />
      <path fill="#fff" fillOpacity=".2" d="m18 22.4 7.2-4.2L18 15z" />
      <path fill="#fff" fillOpacity=".6" d="m10.8 18.2 7.2 4.2V15z" />
    </svg>
  );
}

/** A token's icon: the coin's own mark, the provider's image, or its first letter when there is no image or it fails. */
export function TokenIcon({ token }: { token: Pick<TokenView, 'chain' | 'token' | 'symbol' | 'logo'> }) {
  const [failed, setFailed] = useState(false);
  if (token.token === NATIVE_TOKEN) return token.chain === 'solana' ? <SolanaMark /> : <EthereumMark />;
  if (token.logo && !failed) {
    return (
      <img
        src={token.logo}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${SIZE} bg-mist object-cover`}
      />
    );
  }
  return (
    <span aria-hidden="true" className={`${SIZE} grid place-items-center bg-mist text-sm font-bold text-ink`}>
      {(token.symbol || '?').slice(0, 1).toUpperCase()}
    </span>
  );
}
