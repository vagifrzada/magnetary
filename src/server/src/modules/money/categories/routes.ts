import {
  categoryCovers,
  CategoryCreate,
  CategoryDeleteQuery,
  CategoryPatch,
  type CategoryKind,
  type CategoryUsage,
} from '@magnetary/shared';
import { and, arrayContains, asc, count, eq, inArray, max, or, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { HttpError, isUniqueViolation } from '../../../errors';
import { amountToMinor } from '../../../money';
import { mine, scopeOf, type Scope } from '../../scope';
import type { ModuleDeps } from '../../types';
import { bills, monthBills } from '../../expenses/schema';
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

/** How many transactions (as their category or an extra one) and bills (recurring ones and month rows) use the category. */
async function usageOf(scope: Scope, id: string): Promise<CategoryUsage> {
  const { db } = scope;
  const [[spent], [recurring], [rows]] = await Promise.all([
    db
      .select({ n: count() })
      .from(transactions)
      .where(
        and(
          or(eq(transactions.categoryId, id), arrayContains(transactions.extraCategoryIds, [id])),
          mine(transactions, scope),
        ),
      ),
    db
      .select({ n: count() })
      .from(bills)
      .where(and(eq(bills.categoryId, id), mine(bills, scope))),
    db
      .select({ n: count() })
      .from(monthBills)
      .where(and(eq(monthBills.categoryId, id), mine(monthBills, scope))),
  ]);
  return { transactions: spent?.n ?? 0, bills: (recurring?.n ?? 0) + (rows?.n ?? 0) };
}

/**
 * True while something of a kind the category would stop holding still uses it: expenses (as main or extra category)
 * and bills when it stops being an expense category, incomes when it stops being an income one.
 */
async function usedByDroppedKind(scope: Scope, id: string, from: CategoryKind, to: CategoryKind): Promise<boolean> {
  const dropped = (['expense', 'income'] as const).filter(
    (kind) => categoryCovers(from, kind) && !categoryCovers(to, kind),
  );
  if (dropped.length === 0) return false;
  const { db } = scope;
  const [[rows], [recurring], [monthRows]] = await Promise.all([
    db
      .select({ n: count() })
      .from(transactions)
      .where(
        and(
          inArray(transactions.kind, dropped),
          or(eq(transactions.categoryId, id), arrayContains(transactions.extraCategoryIds, [id])),
          mine(transactions, scope),
        ),
      ),
    dropped.includes('expense')
      ? db
          .select({ n: count() })
          .from(bills)
          .where(and(eq(bills.categoryId, id), mine(bills, scope)))
      : [{ n: 0 }],
    dropped.includes('expense')
      ? db
          .select({ n: count() })
          .from(monthBills)
          .where(and(eq(monthBills.categoryId, id), mine(monthBills, scope)))
      : [{ n: 0 }],
  ]);
  return (rows?.n ?? 0) + (recurring?.n ?? 0) + (monthRows?.n ?? 0) > 0;
}

/** Mounted at /api/money/categories. */
export function categoriesRouter(deps: ModuleDeps): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const scope = scopeOf(req, deps);
    const rows = await scope.db
      .select()
      .from(categories)
      .where(and(mine(categories, scope), req.query.all === '1' ? undefined : eq(categories.archived, false)))
      .orderBy(asc(categories.position));
    res.json(rows.map(toCategoryView));
  });

  router.post('/', async (req, res) => {
    const scope = scopeOf(req, deps);
    const body = CategoryCreate.parse(req.body);
    const limit =
      body.limitAmount != null && body.limitCurrency != null
        ? { limitMinor: amountToMinor(body.limitAmount, 'limitAmount'), limitCurrency: body.limitCurrency }
        : {};
    const wanted = {
      name: body.name,
      kind: body.kind,
      limitMinor: limit.limitMinor ?? null,
      limitCurrency: limit.limitCurrency ?? null,
    };
    // The same id with the same body answers the stored row; any other use of an id is a 409.
    const replay = async () => {
      if (!body.id) return null;
      const [existing] = await scope.db.select().from(categories).where(eq(categories.id, body.id));
      if (!existing) return null;
      const same =
        existing.userId === scope.userId &&
        existing.name === wanted.name &&
        existing.kind === wanted.kind &&
        existing.limitMinor === wanted.limitMinor &&
        existing.limitCurrency === wanted.limitCurrency;
      if (!same) throw new HttpError(409, 'id_conflict');
      return existing;
    };
    const repeated = await replay();
    if (repeated) {
      res.status(200).json(toCategoryView(repeated));
      return;
    }
    const [last] = await scope.db
      .select({ position: max(categories.position) })
      .from(categories)
      .where(mine(categories, scope));
    const [row] = await nameUnique(
      scope.db
        .insert(categories)
        .values({
          id: body.id,
          userId: scope.userId,
          name: body.name,
          kind: body.kind,
          ...limit,
          position: (last?.position ?? -1) + 1,
        })
        .onConflictDoNothing({ target: categories.id })
        .returning(),
    );
    if (!row) {
      // A twin request with the same id won the race between the check above and the insert.
      const twin = await replay();
      if (!twin) throw new HttpError(409, 'id_conflict');
      res.status(200).json(toCategoryView(twin));
      return;
    }
    res.status(201).json(toCategoryView(row));
  });

  router.patch('/:id', async (req, res) => {
    const scope = scopeOf(req, deps);
    const id = IdParam.parse(req.params.id);
    const [existing] = await scope.db
      .select()
      .from(categories)
      .where(and(eq(categories.id, id), mine(categories, scope)));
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
    if (body.kind !== undefined && body.kind !== existing.kind) {
      if (await usedByDroppedKind(scope, id, existing.kind, body.kind)) throw new HttpError(409, 'kind_in_use');
      changes.kind = body.kind;
      // Only an expense category has a limit.
      if (body.kind === 'income') Object.assign(changes, { limitMinor: null, limitCurrency: null });
    }
    if (Object.keys(changes).length === 0) {
      res.json(toCategoryView(existing));
      return;
    }
    const [row] = await nameUnique(
      scope.db
        .update(categories)
        .set(changes)
        .where(and(eq(categories.id, id), mine(categories, scope)))
        .returning(),
    );
    res.json(toCategoryView(row!));
  });

  router.get('/:id/usage', async (req, res) => {
    const scope = scopeOf(req, deps);
    const id = IdParam.parse(req.params.id);
    const [existing] = await scope.db
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.id, id), mine(categories, scope)));
    if (!existing) throw new HttpError(404, 'not_found');
    res.json(await usageOf(scope, id));
  });

  /**
   * Deletes an archived category for good. While transactions or bills still use it they move to `?moveTo=`, an active
   * category that holds the same kinds (its own or `both`), in the same database transaction; without one the answer is 409 `in_use`.
   */
  router.delete('/:id', async (req, res) => {
    const scope = scopeOf(req, deps);
    const id = IdParam.parse(req.params.id);
    const { moveTo } = CategoryDeleteQuery.parse(req.query);
    await scope.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(categories)
        .where(and(eq(categories.id, id), mine(categories, scope)))
        .for('update');
      if (!existing) throw new HttpError(404, 'not_found');
      if (existing.kind === 'system') throw new HttpError(400, 'system_category');
      if (!existing.archived) throw new HttpError(409, 'not_archived');

      const usage = await usageOf({ ...scope, db: tx }, id);
      if (usage.transactions + usage.bills > 0) {
        if (moveTo === undefined) throw new HttpError(409, 'in_use');
        const [target] = await tx
          .select()
          .from(categories)
          .where(and(eq(categories.id, moveTo), mine(categories, scope)));
        if (!target || target.id === id || target.archived || !categoryCovers(target.kind, existing.kind)) {
          throw new HttpError(400, 'bad_move_target');
        }
        // An extra category moves too, unless the row already has the new one (as its own or an extra): then it just goes.
        await tx
          .update(transactions)
          .set({
            extraCategoryIds: sql`case when ${transactions.categoryId} = ${moveTo}::uuid or ${moveTo}::uuid = any(${transactions.extraCategoryIds})
              then array_remove(${transactions.extraCategoryIds}, ${id}::uuid)
              else array_replace(${transactions.extraCategoryIds}, ${id}::uuid, ${moveTo}::uuid) end`,
          })
          .where(and(arrayContains(transactions.extraCategoryIds, [id]), mine(transactions, scope)));
        await tx
          .update(transactions)
          .set({
            categoryId: moveTo,
            extraCategoryIds: sql`array_remove(${transactions.extraCategoryIds}, ${moveTo}::uuid)`,
          })
          .where(and(eq(transactions.categoryId, id), mine(transactions, scope)));
        await tx
          .update(bills)
          .set({ categoryId: moveTo })
          .where(and(eq(bills.categoryId, id), mine(bills, scope)));
        await tx
          .update(monthBills)
          .set({ categoryId: moveTo })
          .where(and(eq(monthBills.categoryId, id), mine(monthBills, scope)));
      }
      await tx.delete(categories).where(and(eq(categories.id, id), mine(categories, scope)));
    });
    res.status(204).end();
  });

  return router;
}
