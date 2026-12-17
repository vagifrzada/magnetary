const en = {
  netWorth: 'Net worth',
  thisMonth: (change: string) => `${change} this month`,
  banks: 'Banks',
  crypto: 'Crypto',
  line: (from: string, to: string) => `Net worth over the last 30 days, from ${from} to ${to}`,
};

const az: typeof en = {
  netWorth: 'Xalis sərvət',
  thisMonth: (change) => `${change} bu ay`,
  banks: 'Banklar',
  crypto: 'Kripto',
  line: (from, to) => `Son 30 gündə xalis sərvət: ${from} → ${to}`,
};

export const messages = { en, az };
