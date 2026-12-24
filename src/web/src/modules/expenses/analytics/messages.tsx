import type { ReactNode } from 'react';

const en = {
  // The seven tiles.
  analytics: 'Analytics',
  spentSoFar: 'Spent so far',
  spentIn: (month: string) => `Spent in ${month}`,
  whereItWent: 'Where it went',
  lastSixMonths: 'Last six months',
  dayByDay: 'Day by day',
  billsAgainstEveryday: 'Bills against everyday spending',
  incomeAgainstSpending: 'Income against spending',
  biggestThisMonth: 'Biggest this month',
  biggestIn: (month: string) => `Biggest in ${month}`,
  notStarted: (month: string) => `${month} hasn’t started yet.`,
  loadFailed: 'Couldn’t load analytics.',
  legend: 'Legend',
  day: 'Day',
  month: 'Month',
  spent: 'Spent',
  income: 'Income',
  kept: 'Kept',
  total: 'Total ',
  otherCategories: 'Other categories',

  // Links that open in a new tab.
  openExpense: (title: string, date: string) => `Open ${title} from ${date} in a new tab`,
  openSpendingOn: (date: string) => `Open spending on ${date} in a new tab`,
  openSpendingIn: (month: string) => `Open spending in ${month} in a new tab`,
  openIncomeIn: (month: string) => `Open income in ${month} in a new tab`,
  openCategory: (name: string, amount: string, month: string) =>
    `${name}, ${amount}. Open its spending in ${month} in a new tab`,
  openKind: (kind: string, month: string) => `Open ${kind} in ${month} in a new tab`,

  // Bills against everyday spending.
  monthlyBillsKind: 'monthly bills',
  everydayKind: 'everyday spending',
  split: (bills: number, rest: number) => `Monthly bills ${bills}%, everything else ${rest}%`,
  segment: (name: string, share: number, opens: string) => `${name}, ${share}%. ${opens}`,
  monthlyBills: 'Monthly bills',
  everythingElse: 'Everything else',
  over: (amount: string) => `${amount}, over`,
  byCategory: 'Spending by category',

  // Captions and sentences.
  dayCaption: (month: string) => `Spending by day, ${month}`,
  paceCaption: (month: string) => `Spending pace, ${month}`,
  monthsCaption: 'Spending in the last six months',
  incomeCaption: 'Income and spending by month',
  weekdayLetters: ['M', 'T', 'W', 'T', 'F', 'S', 'S'],
  noIncomeOrSpending: 'No income or spending in these months.',
  noSpendingSix: 'No spending in these six months.',
  atThisPace: (amount: ReactNode, date: string) => (
    <>
      At this pace, about {amount} by {date}.
    </>
  ),

  // The sentences of text.ts.
  sameAs: (by: string) => `The same as by ${by}`,
  lessThan: (percent: number, by: string) => `${percent}% less than by ${by}`,
  moreThan: (percent: number, by: string) => `${percent}% more than by ${by}`,
  mostExpensive: (month: string) => `${month} was your most expensive month of these six.`,
  nothingSpentYet: (month: string) => `Nothing spent in ${month} yet.`,
  nothingSpentIn: (month: string) => `Nothing was spent in ${month}.`,
  weekdays: ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'],
  costliest: (weekday: string, amount: string) => `${weekday} cost you the most, about ${amount} each.`,
  noIncomeRecorded: (month: string) => `No income recorded in ${month}.`,
  noIncomeYet: (month: string) => `No income recorded in ${month} yet.`,
  spentMoreSoFar: (percent: number, month: string) => `So far you’ve spent ${percent}% more than ${month}’s income.`,
  keptSoFar: (percent: number, month: string) => `So far you’ve kept ${percent}% of ${month}’s income.`,
  spentMoreThanIncome: (percent: number, month: string) => `You spent ${percent}% more than ${month}’s income.`,
  keptOnly: (percent: number, month: string) => `You kept ${percent}% of ${month}’s income.`,
  keptSame: (percent: number, month: string, since: string) =>
    `You kept ${percent}% of ${month}’s income, the same as in ${since}.`,
  keptDown: (percent: number, month: string, before: number, since: string) =>
    `You kept ${percent}% of ${month}’s income, down from ${before}% in ${since}.`,
  keptUp: (percent: number, month: string, before: number, since: string) =>
    `You kept ${percent}% of ${month}’s income, up from ${before}% in ${since}.`,
};

const az: typeof en = {
  analytics: 'Analitika',
  spentSoFar: 'İndiyədək xərclənən',
  spentIn: (month) => `${month} üzrə xərc`,
  whereItWent: 'Xərclər hara gedib',
  lastSixMonths: 'Son altı ay',
  dayByDay: 'Gün-gün',
  billsAgainstEveryday: 'Ödənişlər və gündəlik xərclər',
  incomeAgainstSpending: 'Gəlir və xərc',
  biggestThisMonth: 'Bu ayın ən böyük xərcləri',
  biggestIn: (month) => `${month} ayının ən böyük xərcləri`,
  notStarted: (month) => `${month} hələ başlamayıb.`,
  loadFailed: 'Analitikanı yükləmək alınmadı.',
  legend: 'Şərti işarələr',
  day: 'Gün',
  month: 'Ay',
  spent: 'Xərc',
  income: 'Gəlir',
  kept: 'Qalan',
  total: 'Cəmi ',
  otherCategories: 'Digər kateqoriyalar',

  openExpense: (title, date) => `Yeni tabda aç: ${title}, ${date}`,
  openSpendingOn: (date) => `${date} xərclərini yeni tabda aç`,
  openSpendingIn: (month) => `${month} xərclərini yeni tabda aç`,
  openIncomeIn: (month) => `${month} gəlirini yeni tabda aç`,
  openCategory: (name, amount, month) => `${name}, ${amount}. Bu kateqoriyanın ${month} xərclərini yeni tabda aç`,
  openKind: (kind, month) => `Yeni tabda aç: ${kind}, ${month}`,

  monthlyBillsKind: 'aylıq ödənişlər',
  everydayKind: 'gündəlik xərclər',
  split: (bills, rest) => `Aylıq ödənişlər ${bills}%, qalan xərclər ${rest}%`,
  segment: (name, share, opens) => `${name}, ${share}%. ${opens}`,
  monthlyBills: 'Aylıq ödənişlər',
  everythingElse: 'Qalan xərclər',
  over: (amount) => `${amount}, limiti keçib`,
  byCategory: 'Kateqoriyalar üzrə xərc',

  dayCaption: (month) => `Günlər üzrə xərc, ${month}`,
  paceCaption: (month) => `Xərc tempi, ${month}`,
  monthsCaption: 'Son altı ayda xərc',
  incomeCaption: 'Aylar üzrə gəlir və xərc',
  weekdayLetters: ['B', 'Ç', 'Ç', 'C', 'C', 'Ş', 'B'],
  noIncomeOrSpending: 'Bu aylarda gəlir və ya xərc yoxdur.',
  noSpendingSix: 'Bu altı ayda xərc yoxdur.',
  atThisPace: (amount, date) => (
    <>
      Bu templə {date} tarixinədək təxminən {amount} olacaq.
    </>
  ),

  sameAs: (by) => `${by} tarixinədək olanla eynidir`,
  lessThan: (percent, by) => `${by} tarixinədək olandan ${percent}% az`,
  moreThan: (percent, by) => `${by} tarixinədək olandan ${percent}% çox`,
  mostExpensive: (month) => `Bu altı ayın ən xərcli ayı ${month} olub.`,
  nothingSpentYet: (month) => `${month} üçün hələ xərc yoxdur.`,
  nothingSpentIn: (month) => `${month} üçün xərc olmayıb.`,
  weekdays: ['bazar ertəsi', 'çərşənbə axşamı', 'çərşənbə', 'cümə axşamı', 'cümə', 'şənbə', 'bazar'],
  costliest: (weekday, amount) => `Ən çox xərc ${weekday} günlərinə düşür, hər gün orta hesabla təxminən ${amount}.`,
  noIncomeRecorded: (month) => `${month} üçün gəlir qeyd edilməyib.`,
  noIncomeYet: (month) => `${month} üçün hələ gəlir qeyd edilməyib.`,
  spentMoreSoFar: (percent, month) => `${month} gəlirindən hələlik ${percent}% çox xərcləmisiniz.`,
  keptSoFar: (percent, month) => `${month} gəlirinin hələlik ${percent}% hissəsini saxlamısınız.`,
  spentMoreThanIncome: (percent, month) => `${month} gəlirindən ${percent}% çox xərcləmisiniz.`,
  keptOnly: (percent, month) => `${month} gəlirinin ${percent}% hissəsini saxlamısınız.`,
  keptSame: (percent, month, since) =>
    `${month} gəlirinin ${percent}% hissəsini saxlamısınız; ${since} ayında da eyni idi.`,
  keptDown: (percent, month, before, since) =>
    `${month} gəlirinin ${percent}% hissəsini saxlamısınız; ${since} ayında bu ${before}% idi, indi azalıb.`,
  keptUp: (percent, month, before, since) =>
    `${month} gəlirinin ${percent}% hissəsini saxlamısınız; ${since} ayında bu ${before}% idi, indi artıb.`,
};

export const messages = { en, az };
