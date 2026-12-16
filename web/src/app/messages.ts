import type { Messages } from '../lib/i18n';

const en = {
  addIncome: 'Add income',
  addExpense: 'Add expense',
  loading: 'Loading…',
  notFoundTitle: 'Page not found',
  notFoundText: 'There’s nothing at this address.',
  goHome: 'Go to Home',
  wentWrong: 'Something went wrong.',
  reload: 'Reload',
  cantReach: 'Can’t reach the server',
  checkConnection: 'Check your connection and try again.',
};

const az: typeof en = {
  addIncome: 'Gəlir əlavə et',
  addExpense: 'Xərc əlavə et',
  loading: 'Yüklənir…',
  notFoundTitle: 'Səhifə tapılmadı',
  notFoundText: 'Bu ünvanda heç nə yoxdur.',
  goHome: 'Əsas səhifəyə keç',
  wentWrong: 'Nəsə səhv getdi.',
  reload: 'Yenidən yüklə',
  cantReach: 'Serverə qoşulmaq mümkün olmadı',
  checkConnection: 'İnternet bağlantınızı yoxlayın və yenidən cəhd edin.',
};

export const messages: Messages<typeof en> = { en, az };
