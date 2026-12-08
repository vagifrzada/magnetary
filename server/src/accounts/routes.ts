import { AccountCreate, AccountPatch, DISPLAY_CURRENCIES, SetBalance, toMinor } from '@board/shared';
import { asc, eq } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import type { AppDeps } from '../app';
import { accounts, transactions } from '../db/schema';
import { getUnrecordedId } from '../db/seed';
import { HttpError } from '../errors';
import { loadRateBook } from '../fx/store';
import { balanceOf, getAccountOrThrow, toAccountView, toTransactionView, transactionTotals } from './service';

const IdParam = z.uuid();
const ListQuery = z.object({ currency: z.enum(DISPLAY_CURRENCIES).optional() });

/** An amount as the API takes it ('1500.00') becomes minor units; one too large to store is a 400. */
function amountToMinor(amount: string, field: string): number {
  try {
    return toMinor(amount);
  } catch {
    throw new HttpError(400, 'validation', [{ path: [field], message: 'That amount is too large.' }]);
  }
}

/** Mounted at /api/accounts. */
export function accountsRouter(deps: AppDeps): Router {
  const { db, clock } = deps;
  const router = Router();

  router.get('/', async (req, res) => {
    const { currency } = ListQuery.parse(req.query);
    const rows = await db
      .select()
      .from(accounts)
      .where(req.query.all === '1' ? undefined : eq(accounts.archived, false))
      .orderBy(asc(accounts.createdAt), asc(accounts.name));
    const totals = await transactionTotals(db);
    const views = rows.map((row) => toAccountView(row, row.openingBalanceMinor + (totals.get(row.id) ?? 0)));
    if (!currency) {
      res.json(views);
      return;
    }
    const rates = await loadRateBook(db);
    const today = clock.today();
    res.json(
      views.map((view) => ({ ...view, displayMinor: rates.convert(view.balanceMinor, view.currency, currency, today) })),
    );
  });

  router.post('/', async (req, res) => {
    const body = AccountCreate.parse(req.body);
    const openingBalanceMinor = amountToMinor(body.openingBalance, 'openingBalance');
    const [row] = await db
      .insert(accounts)
      .values({
        name: body.name,
        type: body.type,
        currency: body.currency,
        openingBalanceMinor,
        openedOn: clock.today(),
      })
      .returning();
    res.status(201).json(toAccountView(row!, openingBalanceMinor));
  });

  router.patch('/:id', async (req, res) => {
    const id = IdParam.parse(req.params.id);
    const account = await getAccountOrThrow(db, id);
    const body = AccountPatch.parse(req.body);
    const balance = await balanceOf(db, id);
    if (body.archived === true && balance !== 0) throw new HttpError(409, 'balance_not_zero');

    const changes: Partial<typeof accounts.$inferInsert> = {};
    if (body.name !== undefined) changes.name = body.name;
    if (body.archived !== undefined) changes.archived = body.archived;
    if (Object.keys(changes).length === 0) {
      res.json(toAccountView(account, balance));
      return;
    }
    const [row] = await db.update(accounts).set(changes).where(eq(accounts.id, id)).returning();
    res.json(toAccountView(row!, balance));
  });

  router.post('/:id/set-balance', async (req, res) => {
    const id = IdParam.parse(req.params.id);
    const body = SetBalance.parse(req.body);
    const target = amountToMinor(body.balance, 'balance');

    const result = await db.transaction(async (tx) => {
      // Lock the account row so two concurrent corrections cannot both start from the same balance.
      const [account] = await tx.select().from(accounts).where(eq(accounts.id, id)).for('update');
      if (!account) throw new HttpError(404, 'not_found');
      if (account.archived) throw new HttpError(409, 'account_archived');
      const difference = target - (await balanceOf(tx, id));
      if (difference === 0) return { account, correction: null };
      const [row] = await tx
        .insert(transactions)
        .values({
          accountId: id,
          kind: 'correction',
          amountMinor: difference,
          categoryId: await getUnrecordedId(tx),
          date: body.date,
          note: '',
        })
        .returning();
      return { account, correction: toTransactionView(row!, account.currency) };
    });
    res.json({ account: toAccountView(result.account, target), correction: result.correction });
  });

  return router;
}
