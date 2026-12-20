import { TagCreate, TagPatch, type TagView } from '@magnetary/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { HttpError, isUniqueViolation } from '../../../errors';
import { mine, scopeOf, type Scope } from '../../scope';
import type { ModuleDeps } from '../../types';
import { tags, transactions } from '../schema';

const IdParam = z.uuid();

/** A tag name that is taken (any case) is a 409; any other failure passes through. */
async function nameUnique<T>(query: Promise<T>): Promise<T> {
  try {
    return await query;
  } catch (error) {
    if (isUniqueViolation(error)) throw new HttpError(409, 'duplicate_name');
    throw error;
  }
}

/** The user's tags, each with how many of their transactions carry it. */
async function listTags(scope: Scope, only?: string): Promise<TagView[]> {
  // Written out in full: inside a subquery Drizzle would print `${tags.id}` unqualified, and it would read as the row's own id.
  const uses = sql<number>`(select count(*) from transactions t where t.user_id = tags.user_id and tags.id = any(t.tag_ids))`;
  const rows = await scope.db
    .select({ id: tags.id, name: tags.name, uses: uses.mapWith(Number) })
    .from(tags)
    .where(and(mine(tags, scope), only ? eq(tags.id, only) : undefined))
    .orderBy(asc(sql`lower(${tags.name})`));
  return rows;
}

/** Mounted at /api/money/tags. */
export function tagsRouter(deps: ModuleDeps): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    res.json(await listTags(scopeOf(req, deps)));
  });

  router.post('/', async (req, res) => {
    const scope = scopeOf(req, deps);
    const body = TagCreate.parse(req.body);
    // The same id with the same name answers the stored tag; any other use of an id is a 409.
    const replay = async () => {
      if (!body.id) return null;
      const [existing] = await scope.db.select().from(tags).where(eq(tags.id, body.id));
      if (!existing) return null;
      if (existing.userId !== scope.userId || existing.name !== body.name) throw new HttpError(409, 'id_conflict');
      return (await listTags(scope, existing.id))[0]!;
    };
    const repeated = await replay();
    if (repeated) {
      res.status(200).json(repeated);
      return;
    }
    const [row] = await nameUnique(
      scope.db
        .insert(tags)
        .values({ id: body.id, userId: scope.userId, name: body.name })
        .onConflictDoNothing({ target: tags.id })
        .returning({ id: tags.id }),
    );
    if (!row) {
      // A twin request with the same id won the race between the check above and the insert.
      const twin = await replay();
      if (!twin) throw new HttpError(409, 'id_conflict');
      res.status(200).json(twin);
      return;
    }
    const [view] = await listTags(scope, row.id);
    res.status(201).json(view);
  });

  router.patch('/:id', async (req, res) => {
    const scope = scopeOf(req, deps);
    const id = IdParam.parse(req.params.id);
    const body = TagPatch.parse(req.body);
    const [row] = await nameUnique(
      scope.db
        .update(tags)
        .set({ name: body.name })
        .where(and(eq(tags.id, id), mine(tags, scope)))
        .returning({ id: tags.id }),
    );
    if (!row) throw new HttpError(404, 'not_found');
    const [view] = await listTags(scope, id);
    res.json(view);
  });

  /** Deletes a tag and takes it off every transaction that carried it. */
  router.delete('/:id', async (req, res) => {
    const scope = scopeOf(req, deps);
    const id = IdParam.parse(req.params.id);
    await scope.db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: tags.id })
        .from(tags)
        .where(and(eq(tags.id, id), mine(tags, scope)))
        .for('update');
      if (!existing) throw new HttpError(404, 'not_found');
      await tx
        .update(transactions)
        .set({ tagIds: sql`array_remove(${transactions.tagIds}, ${id}::uuid)` })
        .where(and(sql`${id}::uuid = any(${transactions.tagIds})`, mine(transactions, scope)));
      await tx.delete(tags).where(and(eq(tags.id, id), mine(tags, scope)));
    });
    res.status(204).end();
  });

  return router;
}
