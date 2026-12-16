import { AccountCreate, AccountPatch, DISPLAY_CURRENCIES, MANUAL_ACCOUNT_TYPES, SetBalance } from '@magnetary/shared';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../../../errors';
import { amountToMinor } from '../../../money';
import { mine, scopeOf } from '../../scope';
import type { ModuleDeps } from '../../types';
import { loadRateBook } from '../fx/store';
import { accounts, transactions } from '../schema';
import { getUnrecordedId } from '../seed';
import {
  balanceOf,
  deleteAccountRow,
  getAccountOrThrow,
  requireManualAccount,
  toAccountView,
  toTransactionView,
  transactionTotals,
} from './service';

const IdParam = z.uuid();
const ListQuery = z.object({ currency: z.enum(DISPLAY_CURRENCIES).optional() });

/** Mounted at /api/money/accounts. */
export function accountsRouter(deps: ModuleDeps): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const scope = scopeOf(req, deps);
    const { currency } = ListQuery.parse(req.query);
    const rows = await scope.db
      .select()
      .from(accounts)
      .where(
        and(
          mine(accounts, scope),
          inArray(accounts.type, [...MANUAL_ACCOUNT_TYPES]),
          req.query.all === '1' ? undefined : eq(accounts.archived, false),
        ),
      )
      .orderBy(asc(accounts.createdAt), asc(accounts.name));
    const totals = await transactionTotals(scope);
    const views = rows.map((row) => toAccountView(row, row.openingBalanceMinor + (totals.get(row.id) ?? 0)));
    if (!currency) {
      res.json(views);
      return;
    }
    const rates = await loadRateBook(scope.db);
    const today = scope.clock.today();
    res.json(
      views.map((view) => ({
        ...view,
        displayMinor: rates.convert(view.balanceMinor, view.currency, currency, today),
      })),
    );
  });

  router.post('/', async (req, res) => {
    const scope = scopeOf(req, deps);
    const body = AccountCreate.parse(req.body);
    const openingBalanceMinor = amountToMinor(body.openingBalance, 'openingBalance');
    const [row] = await scope.db
      .insert(accounts)
      .values({
        userId: scope.userId,
        name: body.name,
        type: body.type,
        currency: body.currency,
        openingBalanceMinor,
        openedOn: scope.clock.today(),
      })
      .returning();
    res.status(201).json(toAccountView(row!, openingBalanceMinor));
  });

  router.patch('/:id', async (req, res) => {
    const scope = scopeOf(req, deps);
    const id = IdParam.parse(req.params.id);
    const account = requireManualAccount(await getAccountOrThrow(scope, id));
    const body = AccountPatch.parse(req.body);
    const balance = await balanceOf(scope, id);
    if (body.archived === true && balance !== 0) throw new HttpError(409, 'balance_not_zero');

    const changes: Partial<typeof accounts.$inferInsert> = {};
    if (body.name !== undefined) changes.name = body.name;
    if (body.type !== undefined) changes.type = body.type;
    if (body.currency !== undefined) changes.currency = body.currency;
    if (body.archived !== undefined) changes.archived = body.archived;
    if (Object.keys(changes).length === 0) {
      res.json(toAccountView(account, balance));
      return;
    }
    const [row] = await scope.db
      .update(accounts)
      .set(changes)
      .where(and(eq(accounts.id, id), mine(accounts, scope)))
      .returning();
    res.json(toAccountView(row!, balance));
  });

  /** Deletes a bank or cash account with every transaction on it (see `deleteAccountRow`). */
  router.delete('/:id', async (req, res) => {
    const scope = scopeOf(req, deps);
    const id = IdParam.parse(req.params.id);
    await scope.db.transaction(async (tx) => {
      const [account] = await tx
        .select()
        .from(accounts)
        .where(and(eq(accounts.id, id), mine(accounts, scope)))
        .for('update');
      if (!account) throw new HttpError(404, 'not_found');
      await deleteAccountRow({ ...scope, db: tx }, requireManualAccount(account));
    });
    res.status(204).end();
  });

  router.post('/:id/set-balance', async (req, res) => {
    const scope = scopeOf(req, deps);
    const id = IdParam.parse(req.params.id);
    const body = SetBalance.parse(req.body);
    const target = amountToMinor(body.balance, 'balance');

    const result = await scope.db.transaction(async (tx) => {
      const inTx = { ...scope, db: tx };
      // Lock the account row so two concurrent corrections cannot both start from the same balance.
      const [account] = await tx
        .select()
        .from(accounts)
        .where(and(eq(accounts.id, id), mine(accounts, scope)))
        .for('update');
      if (!account) throw new HttpError(404, 'not_found');
      requireManualAccount(account);
      if (account.archived) throw new HttpError(409, 'account_archived');
      const difference = target - (await balanceOf(inTx, id));
      if (difference === 0) return { account, correction: null };
      const [row] = await tx
        .insert(transactions)
        .values({
          userId: scope.userId,
          accountId: id,
          kind: 'correction',
          amountMinor: difference,
          categoryId: await getUnrecordedId(inTx),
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
