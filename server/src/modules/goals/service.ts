import {
  fromMinor,
  nextPeriod,
  toMinor,
  type GoalCreate,
  type GoalKind,
  type GoalPatch,
  type GoalReorder,
  type GoalView,
} from '@magnetary/shared';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { alias, type PgUpdateSetSource } from 'drizzle-orm/pg-core';
import type { Db } from '../../db/client';
import { HttpError } from '../../errors';
import { goals } from './schema';

type GoalRow = typeof goals.$inferSelect;
type GoalChanges = PgUpdateSetSource<typeof goals>;
type NewGoal = Omit<typeof goals.$inferInsert, 'position'>;

const copy = alias(goals, 'copy');

const toView = (row: GoalRow, moved: boolean): GoalView => ({
  id: row.id,
  kind: row.kind as GoalKind,
  period: row.period,
  title: row.title,
  target: row.targetHundredths === null ? null : fromMinor(row.targetHundredths),
  current: fromMinor(row.currentHundredths),
  unit: row.unit,
  done: row.done,
  archived: row.archivedAt !== null,
  moved,
  carried: row.movedFrom !== null,
});

/** Goals with the id of the copy made of each, if any, in position order. */
function selectGoals(db: Db) {
  return db
    .select({ goal: goals, copyId: copy.id })
    .from(goals)
    .leftJoin(copy, eq(copy.movedFrom, goals.id))
    .orderBy(asc(goals.position), asc(goals.createdAt), asc(goals.id));
}

export async function listGoals(
  db: Db,
  query: { kind: GoalKind; period: string; includeArchived: boolean },
): Promise<GoalView[]> {
  const rows = await selectGoals(db).where(
    and(
      eq(goals.kind, query.kind),
      eq(goals.period, query.period),
      query.includeArchived ? undefined : isNull(goals.archivedAt),
    ),
  );
  return rows.map((row) => toView(row.goal, row.copyId !== null));
}

export async function goalView(db: Db, id: string): Promise<GoalView> {
  const [row] = await selectGoals(db).where(eq(goals.id, id));
  if (!row) throw new HttpError(404, 'not_found');
  return toView(row.goal, row.copyId !== null);
}

/** The position after the last goal of a period, archived goals included. */
const endOfPeriod = (kind: string, period: string, exceptId?: string) =>
  sql`(select coalesce(max(${goals.position}), -1) + 1 from ${goals} where ${goals.kind} = ${kind} and ${goals.period} = ${period}${exceptId ? sql` and ${goals.id} <> ${exceptId}` : sql``})`;

function sameContent(existing: GoalRow, wanted: NewGoal): boolean {
  return (
    existing.kind === wanted.kind &&
    existing.period === wanted.period &&
    existing.title === wanted.title &&
    existing.targetHundredths === (wanted.targetHundredths ?? null) &&
    existing.unit === (wanted.unit ?? '') &&
    existing.currentHundredths === (wanted.currentHundredths ?? 0)
  );
}

/** What a repeated POST with a known id answers: the stored goal if the body matches it, else 409. */
async function replay(db: Db, id: string, wanted: NewGoal): Promise<GoalView | null> {
  const [existing] = await db.select().from(goals).where(eq(goals.id, id));
  if (!existing) return null;
  if (!sameContent(existing, wanted)) throw new HttpError(409, 'id_conflict');
  return goalView(db, id);
}

/** Puts a goal at the end of its period. `created` is false when the same id was posted before with the same body. */
export async function createGoal(db: Db, input: GoalCreate): Promise<{ view: GoalView; created: boolean }> {
  const row: NewGoal = {
    id: input.id,
    kind: input.kind,
    period: input.period,
    title: input.title,
    targetHundredths: input.target == null ? null : toMinor(input.target),
    unit: input.unit ?? '',
    currentHundredths: input.current === undefined ? 0 : toMinor(input.current),
  };
  if (input.id) {
    const repeated = await replay(db, input.id, row);
    if (repeated) return { view: repeated, created: false };
  }
  const [inserted] = await db
    .insert(goals)
    .values({ ...row, position: endOfPeriod(input.kind, input.period) })
    .onConflictDoNothing({ target: goals.id })
    .returning({ id: goals.id });
  if (inserted) return { view: await goalView(db, inserted.id), created: true };
  // A twin request with the same id won the race between the check above and the insert.
  const repeated = input.id ? await replay(db, input.id, row) : null;
  if (!repeated) throw new HttpError(409, 'id_conflict');
  return { view: repeated, created: false };
}

/** Edits, ticks, archives or restores one goal and returns it as it is afterwards. */
export async function patchGoal(db: Db, id: string, patch: GoalPatch): Promise<GoalView> {
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(goals).where(eq(goals.id, id)).for('update');
    if (!row) throw new HttpError(404, 'not_found');
    const onlyArchived = Object.keys(patch).length === 1 && patch.archived !== undefined;

    if (row.archivedAt !== null) {
      if (!onlyArchived) throw new HttpError(409, 'goal_archived');
      if (patch.archived === false) {
        await tx
          .update(goals)
          .set({ archivedAt: null, position: endOfPeriod(row.kind, row.period, row.id) })
          .where(eq(goals.id, id));
      }
      return;
    }

    const changes: GoalChanges = {};
    if (patch.title !== undefined) changes.title = patch.title;
    const target =
      patch.target === undefined ? row.targetHundredths : patch.target === null ? null : toMinor(patch.target);
    if (patch.target !== undefined) changes.targetHundredths = target;
    if (target === null) {
      if (patch.unit || patch.current !== undefined) throw new HttpError(400, 'goal_has_no_target');
      if (patch.target === null) Object.assign(changes, { unit: '', currentHundredths: 0 });
    }
    if (patch.unit !== undefined) changes.unit = patch.unit;
    const current = patch.current === undefined ? undefined : toMinor(patch.current);
    if (current !== undefined) changes.currentHundredths = current;
    if (patch.done !== undefined) changes.done = patch.done;

    if (patch.done === undefined && current !== undefined && target !== null) {
      if (row.currentHundredths < target && current >= target) changes.done = true;
    }
    if (patch.archived === true) changes.archivedAt = sql`now()`;

    if (Object.keys(changes).length > 0) await tx.update(goals).set(changes).where(eq(goals.id, id));
  });
  return goalView(db, id);
}

/** Saves the order of a period's live goals; `ids` must be exactly those goals, each once. */
export async function reorderGoals(db: Db, input: GoalReorder): Promise<void> {
  await db.transaction(async (tx) => {
    const live = await tx
      .select({ id: goals.id })
      .from(goals)
      .where(and(eq(goals.kind, input.kind), eq(goals.period, input.period), isNull(goals.archivedAt)))
      .for('update');
    const wanted = new Set(input.ids);
    if (wanted.size !== input.ids.length || live.length !== wanted.size || live.some((goal) => !wanted.has(goal.id))) {
      throw new HttpError(400, 'invalid_reorder');
    }
    for (const [position, id] of input.ids.entries()) {
      await tx.update(goals).set({ position }).where(eq(goals.id, id));
    }
  });
}

/** Copies an unfinished goal to the end of the next period, once. `created` is false when the copy already existed. */
export async function moveGoal(db: Db, id: string): Promise<{ view: GoalView; created: boolean }> {
  const [row] = await db.select().from(goals).where(eq(goals.id, id));
  if (!row) throw new HttpError(404, 'not_found');
  if (row.done) throw new HttpError(409, 'goal_done');
  if (row.archivedAt !== null) throw new HttpError(409, 'goal_archived');

  const period = nextPeriod(row.kind as GoalKind, row.period);
  const [inserted] = await db
    .insert(goals)
    .values({
      kind: row.kind,
      period,
      title: row.title,
      targetHundredths: row.targetHundredths,
      unit: row.unit,
      currentHundredths: row.currentHundredths,
      position: endOfPeriod(row.kind, period),
      movedFrom: row.id,
    })
    .onConflictDoNothing({ target: goals.movedFrom })
    .returning({ id: goals.id });
  // A copy made earlier, or by a twin request that won the insert, stays where it is.
  const [existing] = inserted
    ? [inserted]
    : await db.select({ id: goals.id }).from(goals).where(eq(goals.movedFrom, id));
  return { view: await goalView(db, existing!.id), created: inserted !== undefined };
}
