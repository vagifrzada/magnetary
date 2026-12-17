const en = {
  loadFailed: 'Couldn’t load the charts.',

  // Worth over time
  worthTitle: 'Worth over time',
  worthNeedsDays: 'The chart starts once the wallet has more than a day of history.',
  worth: 'Worth',
  netIn: 'Net in',
  worthLabel: 'Worth over time. Use the arrow keys to move between days.',
  estimated: 'On days a token had no market price, the price at its nearest transfer stands in.',
  worthCaption: 'Worth and net in at the end of each day',
  worthHead: ['Day', 'Worth', 'Net in'],

  // What it holds
  allocationTitle: 'What it holds',
  noPrices: 'Nothing with a price yet.',
  others: (n: number) => `${n} others`,
  shareLabel: 'Share of the wallet by token',

  // In and out by month
  monthsTitle: 'In and out by month',
  last12: 'Last 12 months',
  noFlows: 'Nothing came in or went out in the last twelve months.',
  in: 'In',
  out: 'Out',
  monthsCaption: 'Money in and out by month',
  monthsHead: ['Month', 'In', 'Out'],

  // Result by token
  resultsTitle: 'Result by token',
  noResults: 'No priced transfers yet.',
  resultsHead: ['Token', 'Avg buy price', 'Net in', 'Worth', 'Gain'],
  noneLeft: 'None left',
  held: (amount: string) => `${amount} held`,

  // Activity
  activityTitle: 'Activity',
  transfers: (n: number) => (n === 1 ? '1 transfer' : `${n} transfers`),
  noTransfers: 'No transfers yet.',
  received: 'Received',
  sent: 'Sent',
  now: (amount: string) => `Now ${amount}`,
  view: 'View',
  viewLabel: (received: boolean, what: string, when: string, explorer: string) =>
    `View ${received ? 'received' : 'sent'} ${what}, ${when}, on ${explorer}`,
  showFewer: 'Show fewer',
  showAll: (n: number) => `Show all ${n}`,
  latest: (shown: number, total: number) => `The latest ${shown} of ${total}.`,
};

const az: typeof en = {
  loadFailed: 'Qrafikləri yükləmək alınmadı.',

  worthTitle: 'Zamanla dəyər',
  worthNeedsDays: 'Pul kisəsinin tarixçəsi bir gündən çox olanda qrafik başlayır.',
  worth: 'Dəyər',
  netIn: 'Xalis giriş',
  worthLabel: 'Zamanla dəyər. Günlər arasında keçmək üçün ox düymələrindən istifadə edin.',
  estimated: 'Tokenin bazar qiyməti olmayan günlərdə ən yaxın köçürmədəki qiymət istifadə olunur.',
  worthCaption: 'Hər günün sonunda dəyər və xalis giriş',
  worthHead: ['Gün', 'Dəyər', 'Xalis giriş'],

  allocationTitle: 'Pul kisəsində olanlar',
  noPrices: 'Hələ qiyməti olan heç nə yoxdur.',
  others: (n) => `${n} digər`,
  shareLabel: 'Pul kisəsinin tokenlər üzrə payı',

  monthsTitle: 'Aylar üzrə giriş və çıxış',
  last12: 'Son 12 ay',
  noFlows: 'Son on iki ayda nə giriş, nə də çıxış olub.',
  in: 'Giriş',
  out: 'Çıxış',
  monthsCaption: 'Aylar üzrə daxil olan və çıxan pul',
  monthsHead: ['Ay', 'Giriş', 'Çıxış'],

  resultsTitle: 'Tokenlər üzrə nəticə',
  noResults: 'Hələ qiymətli köçürmə yoxdur.',
  resultsHead: ['Token', 'Orta alış qiyməti', 'Xalis giriş', 'Dəyər', 'Qazanc'],
  noneLeft: 'Qalmayıb',
  held: (amount) => `${amount} saxlanılır`,

  activityTitle: 'Fəaliyyət',
  transfers: (n) => `${n} köçürmə`,
  noTransfers: 'Hələ köçürmə yoxdur.',
  received: 'Alındı',
  sent: 'Göndərildi',
  now: (amount) => `İndi ${amount}`,
  view: 'Bax',
  viewLabel: (received, what, when, explorer) =>
    `${explorer} üzərində bax: ${received ? 'alındı' : 'göndərildi'} ${what}, ${when}`,
  showFewer: 'Daha az göstər',
  showAll: (n) => `Hamısını göstər (${n})`,
  latest: (shown, total) => `Cəmi ${total} köçürmə var, sonuncu ${shown} göstərilir.`,
};

export const messages = { en, az };
