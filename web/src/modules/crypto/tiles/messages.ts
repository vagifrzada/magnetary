const en = {
  crypto: 'Crypto',
  empty: 'No wallets yet. Add one in Accounts.',
  more: (n: number) => `+${n} more`,
};

const az: typeof en = {
  crypto: 'Kripto',
  empty: 'Hələ pul kisəsi yoxdur. Hesablar bölməsində əlavə edin.',
  more: (n) => `+${n} daha`,
};

export const messages = { en, az };
