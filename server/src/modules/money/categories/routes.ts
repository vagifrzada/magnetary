import { CategoryCreate, CategoryDeleteQuery, CategoryPatch, type CategoryUsage } from '@magnetary/shared';
import { asc, count, eq, max } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { HttpError, isUniqueViolation } from '../../../errors';
import { amountToMinor } from '../../../money';
import type { ModuleDeps } from '../../types';
import { bills, monthBills } from '../../expenses/schema';
import type { DbExecutor } from '../accounts/service';
import { categories, transactions } from '../schema';
import { toCategoryView } from './view';

const IdParam = z.uuid();

/** A category name that is taken is a 409; any other failure passes through. */
async function nameUnique<T>(query: Promise<T>): Promise<T> {
  try {
    return await query;
  } catch (error) {
    if (isUniqueViolation(error)) throw new HttpError(409, 'duplicate_name');
    throw error;
  }
}

/** How many transactions and bills (recurring ones and month rows) point at the category. */
async function usageOf(db: DbExecutor, id: string): Promise<CategoryUsage> {
  const [[spent], [recurring], [rows]] = await Promise.all([
    db.select({ n: count() }).from(transactions).where(eq(transactions.categoryId, id)),
    db.select({ n: count() }).from(bills).where(eq(bills.categoryId, id)),
    db.select({ n: count() }).from(monthBills).where(eq(monthBills.categoryId, id)),
  ]);
  return { transactions: spent?.n ?? 0, bills: (recurring?.n ?? 0) + (rows?.n ?? 0) };
}

/** Mounted at /api/money/categories. */
export function categoriesRouter(deps: ModuleDeps): Router {
  const { db } = deps;
  const router = Router();

  router.get('/', async (req, res) => {
    const rows = await db
      .select()
      .from(categories)
      .where(req.query.all === '1' ? undefined : eq(categories.archived, false))
      .orderBy(asc(categories.position));
    res.json(rows.map(toCategoryView));
  });

  router.post('/', async (req, res) => {
    const body = CategoryCreate.parse(req.body);
    const limit =
      body.limitAmount != null && body.limitCurrency != null
        ? { limitMinor: amountToMinor(body.limitAmount, 'limitAmount'), limitCurrency: body.limitCurrency }
        : {};
    const [last] = await db.select({ position: max(categories.position) }).from(categories);
    const [row] = await nameUnique(
      db
        .insert(categories)
        .values({ name: body.name, kind: body.kind, ...limit, position: (last?.position ?? -1) + 1 })
        .returning(),
    );
    res.status(201).json(toCategoryView(row!));
  });

  router.patch('/:id', async (req, res) => {
    const id = IdParam.parse(req.params.id);
    const [existing] = await db.select().from(categories).where(eq(categories.id, id));
    if (!existing) throw new HttpError(404, 'not_found');
    if (existing.kind === 'system') throw new HttpError(400, 'system_category');

    const body = CategoryPatch.parse(req.body);
    const changes: Partial<typeof categories.$inferInsert> = {};
    if (body.name !== undefined) changes.name = body.name;
    if (body.archived !== undefined) changes.archived = body.archived;
    if (body.limitAmount !== undefined && body.limitCurrency !== undefined) {
      changes.limitMinor = body.limitAmount === null ? null : amountToMinor(body.limitAmount, 'limitAmount');
      changes.limitCurrency = body.limitCurrency;
    }
    if (Object.keys(changes).length === 0) {
      res.json(toCategoryView(existing));
      return;
    }
    const [row] = await nameUnique(db.update(categories).set(changes).where(eq(categories.id, id)).returning());
    res.json(toCategoryView(row!));
  });

  router.get('/:id/usage', async (req, res) => {
    const id = IdParam.parse(req.params.id);
    const [existing] = await db.select({ id: categories.id }).from(categories).where(eq(categories.id, id));
    if (!existing) throw new HttpError(404, 'not_found');
    res.json(await usageOf(db, id));
  });

  /**
   * Deletes an archived category for good. While transactions or bills still use it they move to `?moveTo=`, an active
   * category of the same kind, in the same database transaction; without one the answer is 409 `in_use`.
   */
  router.delete('/:id', async (req, res) => {
    const id = IdParam.parse(req.params.id);
    const { moveTo } = CategoryDeleteQuery.parse(req.query);
    await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(categories).where(eq(categories.id, id)).for('update');
      if (!existing) throw new HttpError(404, 'not_found');
      if (existing.kind === 'system') throw new HttpError(400, 'system_category');
      if (!existing.archived) throw new HttpError(409, 'not_archived');

      const usage = await usageOf(tx, id);
      if (usage.transactions + usage.bills > 0) {
        if (moveTo === undefined) throw new HttpError(409, 'in_use');
        const [target] = await tx.select().from(categories).where(eq(categories.id, moveTo));
        if (!target || target.id === id || target.archived || target.kind !== existing.kind) {
          throw new HttpError(400, 'bad_move_target');
        }
        await tx.update(transactions).set({ categoryId: moveTo }).where(eq(transactions.categoryId, id));
        await tx.update(bills).set({ categoryId: moveTo }).where(eq(bills.categoryId, id));
        await tx.update(monthBills).set({ categoryId: moveTo }).where(eq(monthBills.categoryId, id));
      }
      await tx.delete(categories).where(eq(categories.id, id));
    });
    res.status(204).end();
  });

  return router;
}
