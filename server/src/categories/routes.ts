import { CategoryCreate, CategoryPatch, toMinor, type CategoryView } from '@board/shared';
import { asc, eq, max } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import type { AppDeps } from '../app';
import { categories } from '../db/schema';
import { HttpError } from '../errors';

const IdParam = z.uuid();

type CategoryRow = typeof categories.$inferSelect;

function toView(row: CategoryRow): CategoryView {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    limitMinor: row.limitMinor,
    limitCurrency: row.limitCurrency,
    position: row.position,
    archived: row.archived,
  };
}

/** A limit as the API takes it ('500.00') becomes minor units; an amount too large to store is a 400. */
function limitToMinor(amount: string): number {
  try {
    return toMinor(amount);
  } catch {
    throw new HttpError(400, 'validation', [{ path: ['limitAmount'], message: 'That limit is too large.' }]);
  }
}

/** Postgres reports the unique name index as SQLSTATE 23505; Drizzle wraps it in `cause`. */
async function nameUnique<T>(query: Promise<T>): Promise<T> {
  try {
    return await query;
  } catch (error) {
    const code = (error as { code?: string; cause?: { code?: string } }).cause?.code ?? (error as { code?: string }).code;
    if (code === '23505') throw new HttpError(409, 'duplicate_name');
    throw error;
  }
}

/** Mounted at /api/categories. */
export function categoriesRouter(deps: AppDeps): Router {
  const { db } = deps;
  const router = Router();

  router.get('/', async (req, res) => {
    const rows = await db
      .select()
      .from(categories)
      .where(req.query.all === '1' ? undefined : eq(categories.archived, false))
      .orderBy(asc(categories.position));
    res.json(rows.map(toView));
  });

  router.post('/', async (req, res) => {
    const body = CategoryCreate.parse(req.body);
    const limit =
      body.limitAmount != null && body.limitCurrency != null
        ? { limitMinor: limitToMinor(body.limitAmount), limitCurrency: body.limitCurrency }
        : {};
    const [last] = await db.select({ position: max(categories.position) }).from(categories);
    const [row] = await nameUnique(
      db
        .insert(categories)
        .values({ name: body.name, kind: body.kind, ...limit, position: (last?.position ?? -1) + 1 })
        .returning(),
    );
    res.status(201).json(toView(row!));
  });

  router.patch('/:id', async (req, res) => {
    const id = IdParam.parse(req.params.id);
    const [existing] = await db.select().from(categories).where(eq(categories.id, id));
    if (!existing) throw new HttpError(404, 'not_found');
    if (existing.kind === 'system') throw new HttpError(400, 'system_category');

    const body = CategoryPatch.parse(req.body);
    const changes: Partial<typeof categories.$inferInsert> = {};
    if (body.name !== undefined) changes.name = body.name;
    if (body.kind !== undefined) changes.kind = body.kind;
    if (body.archived !== undefined) changes.archived = body.archived;
    if (body.limitAmount !== undefined && body.limitCurrency !== undefined) {
      changes.limitMinor = body.limitAmount === null ? null : limitToMinor(body.limitAmount);
      changes.limitCurrency = body.limitCurrency;
    }
    if (Object.keys(changes).length === 0) {
      res.json(toView(existing));
      return;
    }
    const [row] = await nameUnique(db.update(categories).set(changes).where(eq(categories.id, id)).returning());
    res.json(toView(row!));
  });

  return router;
}
