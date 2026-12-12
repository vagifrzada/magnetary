import { CategoryCreate, CategoryPatch } from '@magnetary/shared';
import { asc, eq, max } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { HttpError, isUniqueViolation } from '../../../errors';
import { amountToMinor } from '../../../money';
import type { ModuleDeps } from '../../types';
import { categories } from '../schema';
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

  return router;
}
