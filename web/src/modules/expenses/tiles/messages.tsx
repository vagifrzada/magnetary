import type { ReactNode } from 'react';

const en = {
  // The bills tile.
  monthlyBills: 'Monthly bills',
  billsTitle: (month: string) => `Monthly bills (${month})`,
  noBills: 'No bills yet. Add the ones you pay every month.',
  ofTotal: (paid: number, total: number) => `${paid} of ${total}`,
  paidSuffix: ' paid',
  nothingDue: (month: string) => `Nothing due in ${month}.`,
  stillDue: (amount: ReactNode) => <>{amount} still due.</>,
  allPaid: 'All paid.',
  overdueSince: (date: string) => `overdue since ${date}`,
  dueToday: 'due today',
  nextWeekday: (weekday: string) => `next, ${weekday}`,
  nextDate: (date: string) => `next, ${date}`,

  // The spending pace tile.
  spendingPace: 'Spending pace',
  about: (amount: ReactNode, date: string) => (
    <>
      About {amount} by {date}
    </>
  ),
  lastMonthByNow: (date: string, amount: string) => `By ${date} last month: ${amount}.`,

  // The spent tile.
  spentThisMonth: 'Spent this month',
  spentIn: (month: string) => `Spent in ${month}`,
  noLimits: (settings: ReactNode) => <>No limits set. Add one in {settings}.</>,
  settings: 'Settings',
};

const az: typeof en = {
  monthlyBills: 'Aylıq ödənişlər',
  billsTitle: (month) => `Aylıq ödənişlər (${month})`,
  noBills: 'Hələ ödəniş yoxdur. Hər ay ödədiklərinizi əlavə edin.',
  ofTotal: (paid, total) => `${paid} / ${total}`,
  paidSuffix: ' ödənilib',
  nothingDue: (month) => `${month} üçün ödəniləcək heç nə yoxdur.`,
  stillDue: (amount) => <>{amount} hələ ödənilməlidir.</>,
  allPaid: 'Hamısı ödənilib.',
  overdueSince: (date) => `${date} tarixindən gecikib`,
  dueToday: 'bu gün ödənilməlidir',
  nextWeekday: (weekday) => `${weekday} günü ödənilməlidir`,
  nextDate: (date) => `${date} tarixində ödənilməlidir`,

  spendingPace: 'Xərc tempi',
  about: (amount, date) => (
    <>
      Təxminən {amount}, {date} tarixinədək
    </>
  ),
  lastMonthByNow: (date, amount) => `Keçən ay ${date} tarixinədək: ${amount}.`,

  spentThisMonth: 'Bu ayın xərcləri',
  spentIn: (month) => `${month} üzrə xərc`,
  noLimits: (settings) => <>Limit təyin edilməyib. {settings} bölməsində əlavə edin.</>,
  settings: 'Ayarlar',
};

export const messages = { en, az };
