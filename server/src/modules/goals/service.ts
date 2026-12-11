import { fromMinor, toMinor, type GoalCreate, type GoalKind, type GoalView } from '@board/shared';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Db } from '../../db/client';
import { HttpError } from '../../errors';
import { goals } from './schema';

type GoalRow = typeof goals.$inferSelect;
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
  const position = sql`(select coalesce(max(${goals.position}), -1) + 1 from ${goals} where ${goals.kind} = ${input.kind} and ${goals.period} = ${input.period})`;
  const [inserted] = await db
    .insert(goals)
    .values({ ...row, position })
    .onConflictDoNothing({ target: goals.id })
    .returning({ id: goals.id });
  if (inserted) return { view: await goalView(db, inserted.id), created: true };
  // A twin request with the same id won the race between the check above and the insert.
  const repeated = input.id ? await replay(db, input.id, row) : null;
  if (!repeated) throw new HttpError(409, 'id_conflict');
  return { view: repeated, created: false };
}
