import { GOALS_TILES, type GoalsWeekTile } from '@board/shared';
import type { ReactNode } from 'react';
import { TileFrame } from '../../../components/Tile';
import { defineTile, type TileProps } from '../../types';
import { formatGoalProgress } from '../format';
import { ProgressBar } from '../ProgressBar';

/** A label and its figure on one line, the 12 px / 600 row of the mockup, with a bar under it. */
function Row({ label, figure, children }: { label: ReactNode; figure?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mt-1.5 text-xs font-semibold">
      <div className="flex items-baseline justify-between gap-2">
        {label}
        {figure}
      </div>
      {children && <div className="mt-[3px]">{children}</div>}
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
        <>
          <Row
            label={<span>This week</span>}
            figure={
              total === 0 ? (
                <span>None yet</span>
              ) : (
                <span className="num">
                  {done} of {total}
                  <span className="sr-only"> done</span>
                </span>
              )
            }
          >
            {total > 0 && <ProgressBar percent={Math.floor((done * 100) / total)} label="This week’s goals done" />}
          </Row>
          {furthest !== null && (
            <Row
              label={<span className="truncate">{furthest.title}</span>}
              figure={<span className="num shrink-0">{furthest.percent}%</span>}
            >
              <ProgressBar percent={furthest.percent} label={furthest.title} />
              <span className="sr-only">{formatGoalProgress(furthest)}</span>
            </Row>
          )}
        </>
      )}
    </TileFrame>
  );
}

export const goalsTile = defineTile<GoalsWeekTile>({
  id: GOALS_TILES.week,
  title: 'Goals',
  order: 50,
  size: 'half',
  Component: GoalsTileView,
});
