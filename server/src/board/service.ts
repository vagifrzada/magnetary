import {
  addDays,
  lastDayOfMonth,
  monthOf,
  type BoardView,
  type CategoryView,
  type DisplayCurrency,
} from '@board/shared';
import { and, asc, desc, eq, gte, lte } from 'drizzle-orm';
import { checklistFor } from '../bills/service';
import type { Db } from '../db/client';
import { accounts, categories, networthSnapshots, transactions } from '../db/schema';
import { toCategoryView } from '../modules/money/categories/view';
import { activeAccountViews, loadRateBook, netWorth } from '../modules/money/public';
import { cryptoUsdMinor } from '../wallets/service';
import { comingUp, computeLimits, leftToSpend } from './compute';

/** The board for the month `today` falls in, with every amount in `currency`. */
export async function boardFor(db: Db, today: string, currency: DisplayCurrency): Promise<BoardView> {
  const month = monthOf(today);
  const rates = await loadRateBook(db);

  const categoryRows = await db.select().from(categories).orderBy(asc(categories.position));
  const categoryViews = categoryRows.map(toCategoryView);

  // Only expense rows count: corrections, income, transfers and crypto moves never do.
  const expenseRows = await db
    .select({
      categoryId: transactions.categoryId,
      amountMinor: transactions.amountMinor,
      currency: accounts.currency,
      date: transactions.date,
    })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .where(
      and(
        eq(transactions.kind, 'expense'),
        gte(transactions.date, `${month}-01`),
        lte(transactions.date, `${month}-${lastDayOfMonth(month)}`),
      ),
    );
  const expenses = expenseRows.flatMap((row) =>
    row.categoryId === null
      ? []
      : [{ categoryId: row.categoryId, amountMinor: Math.abs(row.amountMinor), currency: row.currency, date: row.date }],
  );

  const checklist = await checklistFor(db, month);
  // Limits, bills { paid, total } and unpaid amounts stay on this month; only "coming up" looks into the next one.
  const nextMonth = monthOf(addDays(`${month}-${lastDayOfMonth(month)}`, 1));
  const lookAhead = [...checklist, ...(await checklistFor(db, nextMonth))];
  const unpaidBills = checklist.filter((item) => item.paid === null);

  const limits = computeLimits({ categories: categoryViews, expenses, unpaidBills, rates, today });

  const worth = netWorth(await activeAccountViews(db), rates, currency, today, await cryptoUsdMinor(db));

  // The latest snapshot of the previous month (the last day's 23:55 run may have been missed), valued in the
  // display currency at its own date.
  const previousMonth = monthOf(addDays(`${month}-01`, -1));
  const [snapshot] = await db
    .select()
    .from(networthSnapshots)
    .where(and(gte(networthSnapshots.date, `${previousMonth}-01`), lte(networthSnapshots.date, `${previousMonth}-${lastDayOfMonth(previousMonth)}`)))
    .orderBy(desc(networthSnapshots.date))
    .limit(1);
  const changeMonthMinor = snapshot
    ? worth.totalMinor - rates.convert(snapshot.totalUsdMinor, 'USD', currency, snapshot.date)
    : null;

  return {
    today,
    month,
    currency,
    netWorth: { ...worth, changeMonthMinor },
    limits,
    leftToSpendMinor: leftToSpend(limits, rates, currency, today),
    comingUp: comingUp(lookAhead, today),
    bills: { paid: checklist.length - unpaidBills.length, total: checklist.length },
  };
}
