import type { AccountView, BillCreate, BillView, Currency } from '@board/shared';
import { eq } from 'drizzle-orm';
import type { Db } from '../src/db/client';
import { categories } from '../src/modules/money/schema';
import type { loggedInAgent } from './helpers';

type Agent = Awaited<ReturnType<typeof loggedInAgent>>;

/** The id of the category called `name`. */
export async function categoryId(db: Db, name: string): Promise<string> {
  const [row] = await db.select().from(categories).where(eq(categories.name, name));
  if (!row) throw new Error(`No category called ${name}`);
  return row.id;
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
