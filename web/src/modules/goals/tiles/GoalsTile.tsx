import { GOALS_TILES, type GoalsWeekTile } from '@magnetary/shared';
import type { ReactNode } from 'react';
import { TileFrame } from '../../../components/Tile';
import { defineTile, type TileProps } from '../../types';
import { formatGoalProgress } from '../format';
import { ProgressBar } from '../ProgressBar';

/** A label over its 26 px figure and a bar, the rhythm of the other wide tiles. The label truncates, the figure never does. */
function Block({ label, figure, children }: { label: ReactNode; figure: ReactNode; children?: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="truncate text-xs font-semibold">{label}</div>
      <div className="num num-public mt-1 text-[26px] leading-none font-extrabold tracking-[-0.02em]">{figure}</div>
      {children && <div className="mt-2.5">{children}</div>}
    </div>
  );
}

function GoalsTileView({ data }: TileProps<GoalsWeekTile>) {
  const { done, total, furthest } = data;

  return (
    <TileFrame title="Goals" to="/goals" tone="lilac">
      {total === 0 && furthest === null ? (
        <p className="mt-2 text-sm">No goals for this week yet. Add one on the Goals page.</p>
      ) : (
        <div className={`mt-2 grid gap-x-4 ${furthest === null ? 'grid-cols-1' : 'grid-cols-2'}`}>
          <Block
            label="This week"
            figure={
              total === 0 ? (
                'None yet'
              ) : (
                <>
                  {done} of {total}
                  <span className="sr-only"> done</span>
                </>
              )
            }
          >
            {total > 0 && <ProgressBar percent={Math.floor((done * 100) / total)} label="This week’s goals done" />}
          </Block>
          {furthest !== null && (
            <Block label={furthest.title} figure={`${furthest.percent}%`}>
              <ProgressBar percent={furthest.percent} label={furthest.title} />
              <span className="sr-only">{formatGoalProgress(furthest)}</span>
            </Block>
          )}
        </div>
      )}
    </TileFrame>
  );
}

export const goalsTile = defineTile<GoalsWeekTile>({
  id: GOALS_TILES.week,
  title: 'Goals',
  order: 65,
  size: 'wide',
  Component: GoalsTileView,
});
