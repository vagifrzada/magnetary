import { periodEnd, type GoalKind } from '@board/shared';
import { useState } from 'react';
import { PRIMARY_BUTTON_CLASS } from '../../components/formControls';
import { LoadError, SkeletonRows } from '../../components/parts';
import { TileFrame } from '../../components/Tile';
import { GoalRow } from './GoalRow';
import { GoalSheet } from './GoalSheet';
import { useGoals } from './hooks';

/** One period's goals in a lilac tile: how many are done, the rows, then Add goal. Archived goals are not listed here. */
export function GoalList({ kind, period, today }: { kind: GoalKind; period: string; today: string }) {
  const query = useGoals(kind, period);
  const goals = query.data?.filter((goal) => !goal.archived);
  const [adding, setAdding] = useState(false);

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
      {goals !== undefined && (
        <>
          <button type="button" onClick={() => setAdding(true)} className={`mt-3 ${PRIMARY_BUTTON_CLASS}`}>
            Add goal
          </button>
          <GoalSheet open={adding} kind={kind} period={period} goal={null} onClose={() => setAdding(false)} />
        </>
      )}
    </TileFrame>
  );
}
