import { periodEnd, type GoalKind } from '@board/shared';
import { LoadError, SkeletonRows } from '../../components/parts';
import { TileFrame } from '../../components/Tile';
import { GoalRow } from './GoalRow';
import { useGoals } from './hooks';

/** One period's goals in a lilac tile: how many are done, then the rows. Archived goals are not listed here. */
export function GoalList({ kind, period, today }: { kind: GoalKind; period: string; today: string }) {
  const query = useGoals(kind, period);
  const goals = query.data?.filter((goal) => !goal.archived);

  return (
    <TileFrame title="Goals" tone="lilac" busy={query.isPending}>
      {goals === undefined ? (
        query.isError ? (
          <LoadError
            message="Couldn’t load these goals."
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        ) : (
          <div className="-mx-2 mt-1">
            <SkeletonRows count={3} />
          </div>
        )
      ) : goals.length === 0 ? (
        <p className="mt-2 text-base">
          {periodEnd(kind, period) < today
            ? `No goals were set for that ${kind}.`
            : `No goals for this ${kind} yet. Add the first one.`}
        </p>
      ) : (
        <>
          <p className="num mt-1 text-[26px] leading-tight font-extrabold">
            {goals.filter((goal) => goal.done).length} of {goals.length}
            <span className="sr-only"> done</span>
          </p>
          {/* Rows sit 8 px in from their own edge, so the list steps out to line them up with the title. */}
          <ul className="-mx-2 mt-1">
            {goals.map((goal) => (
              <GoalRow key={goal.id} goal={goal} />
            ))}
          </ul>
        </>
      )}
    </TileFrame>
  );
}
