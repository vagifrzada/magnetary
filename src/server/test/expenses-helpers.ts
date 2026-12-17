import type { AccountView, BillCreate, BillView, Currency, MonthBillView, MonthView } from '@magnetary/shared';
import { activeFromOnCreate } from '@magnetary/shared';
import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '../src/db/client';
import { scheduleColumns } from '../src/modules/expenses/bills/service';
import { bills, monthBills } from '../src/modules/expenses/schema';
import { categories } from '../src/modules/money/schema';
import { mine, type Scope } from '../src/modules/scope';
import type { loggedInAgent } from './helpers';

type Agent = Awaited<ReturnType<typeof loggedInAgent>>;

/** The id of the category called `name`. */
export async function categoryId(db: Db, name: string): Promise<string> {
  const [row] = await db.select().from(categories).where(eq(categories.name, name));
  if (!row) throw new Error(`No category called ${name}`);
  return row.id;
}

/**
 * Claude (100.00 USD) and Spotify (7.50 USD), monthly on the 1st in Subscriptions, switched on from this month. The
 * app no longer seeds them, but many of these tests are written around them.
 */
export async function seedTestBills(scope: Scope): Promise<void> {
  const [subscriptions] = await scope.db
    .select({ id: categories.id })
    .from(categories)
    .where(and(mine(categories, scope), eq(categories.name, 'Subscriptions')));
  if (!subscriptions) throw new Error('No Subscriptions category');
  await scope.db.insert(bills).values(
    [
      { name: 'Claude', amountMinor: 10000 },
      { name: 'Spotify', amountMinor: 750 },
    ].map((bill) => ({
      ...bill,
      userId: scope.userId,
      currency: 'USD' as const,
      categoryId: subscriptions.id,
      ...scheduleColumns({ kind: 'monthly', day: 1 }),
      activeFrom: activeFromOnCreate('month', scope.clock.today()),
    })),
  );
}

/** A monthly bill on the 1st; `overrides` replace any field. */
export function billBody(categoryId: string, overrides: Partial<BillCreate> = {}): BillCreate {
  return {
    name: 'Rent',
    amount: '800.00',
    currency: 'AZN',
    categoryId,
    schedule: { kind: 'monthly', day: 1 },
    ...overrides,
  };
}

/** Creates a bill through the API and answers its view. */
export async function addBill(agent: Agent, body: BillCreate): Promise<BillView> {
  const res = await agent.post('/api/expenses/bills').send(body);
  if (res.status !== 201) throw new Error(`Adding a bill failed with ${res.status}: ${JSON.stringify(res.body)}`);
  return res.body as BillView;
}

/** Creates a bank account through the API. */
export async function addAccount(agent: Agent, currency: Currency, name = `Bank ${currency}`): Promise<AccountView> {
  const res = await agent.post('/api/money/accounts').send({ name, type: 'bank', currency, openingBalance: '1500.00' });
  if (res.status !== 201) throw new Error(`Adding an account failed with ${res.status}: ${JSON.stringify(res.body)}`);
  return res.body as AccountView;
}

/** The month `GET /api/expenses/months/:month` shows. */
export async function monthOn(agent: Agent, month: string): Promise<MonthView> {
  const res = await agent.get(`/api/expenses/months/${month}`);
  if (res.status !== 200) throw new Error(`Reading ${month} failed with ${res.status}: ${JSON.stringify(res.body)}`);
  return res.body as MonthView;
}

/** The raw `month_bills` rows of `month`, dropped ones included, by due date, name and id. */
export function storedRows(db: Db, month: string) {
  return db
    .select()
    .from(monthBills)
    .where(eq(monthBills.month, month))
    .orderBy(asc(monthBills.dueDate), asc(monthBills.name), asc(monthBills.id));
}

/** Pays a row of `month` on `accountId` and answers the response: a preview is paid through its bill and month. */
export function payRow(agent: Agent, row: MonthBillView, month: string, accountId: string, extra: object = {}) {
  const path = row.preview
    ? `/api/expenses/months/${month}/bills/${row.billId}/pay`
    : `/api/expenses/month-bills/${row.id}/pay`;
  return agent.post(path).send({ accountId, ...extra });
}
