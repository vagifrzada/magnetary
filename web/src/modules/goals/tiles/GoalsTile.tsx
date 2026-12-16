import { GOALS_TILES, type GoalsWeekTile } from '@magnetary/shared';
import type { ReactNode } from 'react';
import { TileFrame } from '../../../components/Tile';
import { textOf, useT } from '../../../lib/i18n';
import { defineTile, type TileProps } from '../../types';
import { formatGoalProgress } from '../format';
import { messages } from '../messages';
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
  const t = useT(messages);
  const { done, total, furthest } = data;

  return (
    <TileFrame title={t.title} to="/goals" tone="lilac">
      {total === 0 && furthest === null ? (
        <p className="mt-2 text-sm">{t.tileNoGoals}</p>
      ) : (
        <div className={`mt-2 grid gap-x-4 ${furthest === null ? 'grid-cols-1' : 'grid-cols-2'}`}>
          <Block
            label={t.tileThisWeek}
            figure={
              total === 0 ? (
                t.none
              ) : (
                <>
                  {t.doneOf(done, total)}
                  <span className="sr-only">{t.doneSr}</span>
                </>
              )
            }
          >
            {total > 0 && <ProgressBar percent={Math.floor((done * 100) / total)} label={t.weekDone} />}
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
  get title() {
    return textOf({ en: 'Goals', az: 'Hədəflər' });
  },
  order: 65,
  size: 'wide',
  Component: GoalsTileView,
});
