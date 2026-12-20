import type { GoalKind, GoalView } from '@magnetary/shared';
import { useRef, useState, type RefObject } from 'react';
import { ArchivedGroup } from '../../components/ArchivedGroup';
import { PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from '../../components/formControls';
import { LoadError, SkeletonRows } from '../../components/parts';
import { ReorderList } from '../../components/ReorderList';
import { TileFrame } from '../../components/Tile';
import { useToast } from '../../components/Toast';
import { useT } from '../../lib/i18n';
import { useFocusNeighborOnRemoval } from './focusNeighbor';
import { addGoalHeading, emptyGoalsLine } from './format';
import { GoalRow } from './GoalRow';
import { GoalSheet } from './GoalSheet';
import { useGoals, useReorderGoals, useUpdateGoal } from './hooks';
import { messages } from './messages';

/**
 * One period's goals in a lilac tile: how many are done, the rows (which can be reordered), Add goal, and the archived
 * goals in a group of their own. The count and the empty line are about the active goals.
 */
export function GoalList({ kind, period, today }: { kind: GoalKind; period: string; today: string }) {
  const t = useT(messages);
  const query = useGoals(kind, period);
  const goals = query.data?.filter((goal) => !goal.archived);
  const archived = query.data?.filter((goal) => goal.archived) ?? [];
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const reorder = useReorderGoals(kind, period);
  const restore = useUpdateGoal(kind, period);
  const toast = useToast();

  async function restoreGoal(id: string, title: string) {
    try {
      await restore.mutateAsync({ id, patch: { archived: false }, title });
      toast(t.goalRestored);
    } catch {
      toast(t.restoreFailed, 'error');
    }
  }

  return (
    <TileFrame title={t.title} titleStyle="heading" tone="lilac" busy={query.isPending} className="!p-5">
      {goals === undefined ? (
        query.isError ? (
          <LoadError message={t.loadFailed} onRetry={() => void query.refetch()} retrying={query.isFetching} />
        ) : (
          <div className="-mx-2 mt-1">
            <SkeletonRows count={3} />
          </div>
        )
      ) : goals.length === 0 ? (
        <p className="mt-2 text-base">{emptyGoalsLine(kind, period, today)}</p>
      ) : (
        <>
          <p className="num num-public mt-1 text-[26px] leading-tight font-extrabold">
            {t.doneOf(goals.filter((goal) => goal.done).length, goals.length)}
            <span className="sr-only">{t.doneSr}</span>
          </p>
          {/* Rows sit 8 px in from their own edge, so the list steps out to line them up with the title. */}
          <div className="-mx-2 mt-1">
            <ReorderList
              items={goals}
              idOf={(goal) => goal.id}
              labelOf={(goal) => goal.title}
              onReorder={(ids) => reorder.mutateAsync({ kind, period, ids })}
              renderRow={(goal) => <GoalRow goal={goal} addButton={addButton} />}
            />
          </div>
        </>
      )}
      {goals !== undefined && (
        <>
          <button
            ref={addButton}
            type="button"
            onClick={() => setAdding(true)}
            className={`mt-3 ${PRIMARY_BUTTON_CLASS}`}
          >
            {t.addGoal}
          </button>
          <GoalSheet
            open={adding}
            title={addGoalHeading(kind, period, today)}
            kind={kind}
            period={period}
            goal={null}
            onClose={() => setAdding(false)}
          />
          {archived.length > 0 && (
            <div className="mt-1">
              <ArchivedGroup count={archived.length}>
                {archived.map((goal) => (
                  <ArchivedGoal
                    key={goal.id}
                    goal={goal}
                    restoring={restore.isPending}
                    onRestore={() => void restoreGoal(goal.id, goal.title)}
                    addButton={addButton}
                  />
                ))}
              </ArchivedGroup>
            </div>
          )}
        </>
      )}
    </TileFrame>
  );
}

/**
 * An archived goal with its Restore button. Once restored it leaves the group, and the keyboard moves to the next
 * Restore, else the previous one, else Add goal (the group goes with its last goal).
 */
function ArchivedGoal({
  goal,
  restoring,
  onRestore,
  addButton,
}: {
  goal: GoalView;
  restoring: boolean;
  onRestore: () => void;
  addButton: RefObject<HTMLElement | null>;
}) {
  const t = useT(messages);
  const row = useRef<HTMLLIElement>(null);
  useFocusNeighborOnRemoval(row, 'button[data-restore-goal]', addButton);
  return (
    <li ref={row} data-focus-row={goal.id} className="flex items-center justify-between gap-3 py-1">
      <span className="min-w-0 text-base text-ink/72 [overflow-wrap:anywhere]">{goal.title}</span>
      <button
        type="button"
        aria-label={t.restoreAria(goal.title)}
        data-restore-goal=""
        disabled={restoring}
        onClick={onRestore}
        className={`shrink-0 ${SECONDARY_BUTTON_CLASS}`}
      >
        {t.restore}
      </button>
    </li>
  );
}
