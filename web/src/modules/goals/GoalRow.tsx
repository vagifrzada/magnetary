import { goalPercent, type GoalView } from '@board/shared';
import { CheckRow } from '../../components/CheckRow';
import { useToast } from '../../components/Toast';
import { formatGoalProgress } from './format';
import { useTickGoal } from './hooks';
import { ProgressBar } from './ProgressBar';

/** The progress sits under the label: 8 px in, then the box (22 px) and its gap (12 px). */
const UNDER_LABEL = 'pl-[42px]';

/** One goal: its box to tick, a tag if it was copied or moved, and for a numeric goal its progress and bar. */
export function GoalRow({ goal }: { goal: GoalView }) {
  const tick = useTickGoal(goal.kind, goal.period);
  const toast = useToast();
  const tag = [goal.carried && `From last ${goal.kind}`, goal.moved && `Moved to next ${goal.kind}`]
    .filter(Boolean)
    .join(' · ');
  const percent = goal.target === null ? null : goalPercent(goal.current, goal.target);

  return (
    <li className="flex flex-wrap items-center [overflow-wrap:anywhere]">
      <div className="min-w-0 flex-1">
        <CheckRow
          checked={goal.done}
          label={goal.title}
          tag={tag || undefined}
          onToggle={() =>
            tick.mutate(
              { id: goal.id, done: !goal.done },
              { onError: () => toast('Couldn’t update the goal. Try again.') },
            )
          }
        />
      </div>
      {percent !== null && (
        <div className={`w-full pr-2 pb-2.5 ${UNDER_LABEL}`}>
          <div className="num mb-1.5 flex items-baseline justify-between gap-3 text-sm text-ink">
            <span>{formatGoalProgress(goal)}</span>
            <span className="shrink-0 font-semibold">{percent}%</span>
          </div>
          <ProgressBar percent={percent} label={`${goal.title} progress`} />
        </div>
      )}
    </li>
  );
}
