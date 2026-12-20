import { goalPercent, type GoalView } from '@magnetary/shared';
import { useRef, useState, type RefObject } from 'react';
import { CheckRow } from '../../components/CheckRow';
import { useT } from '../../lib/i18n';
import { useFocusNeighborOnRemoval } from './focusNeighbor';
import { formatGoalProgress } from './format';
import { GoalSheet } from './GoalSheet';
import { messages } from './messages';
import { useTickGoal } from './hooks';
import { ProgressBar } from './ProgressBar';
import { ProgressSheet } from './ProgressSheet';

/** The progress sits under the label: 8 px in, then the box (22 px) and its gap (12 px). */
const UNDER_LABEL = 'pl-[42px]';

function ChevronIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0 text-ink/72"
    >
      <path d="m7.5 5 5 5-5 5" />
    </svg>
  );
}

function PencilIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12.5 4.5 15.5 7.5 7 16H4v-3z" />
      <path d="m11 6 3 3" />
    </svg>
  );
}

/**
 * One goal, for a list item that holds it: its box to tick, a pencil to edit it, a tag if it was copied or moved, and
 * for a numeric goal its progress (a button that updates it) and bar. A moved goal is history: its copy is the one
 * that changes, so its progress is only shown. When the goal leaves the list (archived), the keyboard moves to the
 * next goal's box, else the previous one's, else `addButton`.
 */
export function GoalRow({ goal, addButton }: { goal: GoalView; addButton: RefObject<HTMLElement | null> }) {
  const t = useT(messages);
  const tick = useTickGoal(goal.kind, goal.period);
  const [sheet, setSheet] = useState<'edit' | 'progress' | null>(null);
  const row = useRef<HTMLDivElement>(null);
  useFocusNeighborOnRemoval(row, '[role="checkbox"]', addButton, sheet !== null);
  const tag = [goal.carried && t.fromLast[goal.kind], goal.moved && t.movedToNext[goal.kind]]
    .filter(Boolean)
    .join(' · ');
  const percent = goal.target === null ? null : goalPercent(goal.current, goal.target);

  return (
    <div ref={row} data-focus-row={goal.id} className="flex flex-wrap items-center [overflow-wrap:anywhere]">
      <div className="min-w-0 flex-1">
        <CheckRow
          checked={goal.done}
          label={goal.title}
          tag={tag || undefined}
          onToggle={() => tick.mutate({ id: goal.id, done: !goal.done, title: goal.title })}
        />
      </div>
      <button
        type="button"
        aria-label={t.editGoalAria(goal.title)}
        onClick={() => setSheet('edit')}
        className="grid size-11 shrink-0 place-items-center rounded-full text-ink outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal active:bg-ink/10"
      >
        <PencilIcon />
      </button>
      {percent !== null && (
        <div className={`w-full pr-2 pb-2.5 ${UNDER_LABEL}`}>
          {goal.moved ? (
            <p className="num num-public mb-0.5 flex min-h-11 w-full items-center justify-between gap-3 text-sm text-ink">
              <span>{formatGoalProgress(goal)}</span>
              <span className="shrink-0 font-semibold">{percent}%</span>
            </p>
          ) : (
            <button
              type="button"
              onClick={() => setSheet('progress')}
              className="num num-public mb-0.5 flex min-h-11 w-full items-center justify-between gap-3 rounded-xl text-left text-sm text-ink outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal"
            >
              <span className="sr-only">{t.updateProgressFor(goal.title)}</span>
              <span>{formatGoalProgress(goal)}</span>
              <span className="flex shrink-0 items-center gap-1">
                <span className="font-semibold">{percent}%</span>
                <ChevronIcon />
              </span>
            </button>
          )}
          <ProgressBar percent={percent} label={t.progressBar(goal.title)} />
        </div>
      )}
      <GoalSheet
        open={sheet === 'edit'}
        title={t.editGoal}
        kind={goal.kind}
        period={goal.period}
        goal={goal}
        onClose={() => setSheet(null)}
      />
      {goal.target !== null && !goal.moved && (
        <ProgressSheet
          open={sheet === 'progress'}
          kind={goal.kind}
          period={goal.period}
          goal={goal}
          onClose={() => setSheet(null)}
        />
      )}
    </div>
  );
}
