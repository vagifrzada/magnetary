import { nextPeriod, type GoalKind, type GoalView } from '@magnetary/shared';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { useToast } from '../../components/Toast';
import { api } from '../../lib/api';
import { tr } from '../../lib/i18n';
import { afterLastMutation, changeCache, refresh } from '../../lib/queries';
import { queueable } from '../../offline';
import { messages } from './messages';
import { goalFns } from './offline';

export const goalKeys = {
  all: ['goals'] as const,
  period: (kind: GoalKind, period: string) => ['goals', kind, period] as const,
};

/** A period's goals, archived ones included: the page shows those in their own group. */
export const goalsUrl = (kind: GoalKind, period: string) => `/api/goals?kind=${kind}&period=${period}&all=1`;

export const goalsQuery = (kind: GoalKind, period: string) =>
  queryOptions({
    queryKey: goalKeys.period(kind, period),
    queryFn: () => api<GoalView[]>(goalsUrl(kind, period)),
  });

/* Another period's goals must never stand in for this one while it loads, so it opts out of keepPreviousData. */
export function useGoals(kind: GoalKind, period: string) {
  return useQuery({
    ...goalsQuery(kind, period),
    placeholderData: undefined,
  });
}

/** Changes to one period's goals share a scope, so the server applies them in the order they were made. */
const goalsScope = (kind: GoalKind, period: string) => `goals:${kind}:${period}`;

/** The ticks of one period share a key, so a tick in one period never holds back another period's reload. */
const tickKey = (kind: GoalKind, period: string) => ['goals', 'tick', kind, period];

const withDone = (goals: GoalView[], id: string, done: boolean) =>
  goals.map((goal) => (goal.id === id ? { ...goal, done } : goal));

/**
 * Ticks or unticks a goal. The row flips at once. If saving fails only that goal flips back, so ticks that overlap
 * never undo each other, and the toast is shown here so it outlives the row. The list and Home reload once the last
 * tick is over.
 */
export function useTickGoal(kind: GoalKind, period: string) {
  const client = useQueryClient();
  const toast = useToast();
  const key = goalKeys.period(kind, period);
  const mutationKey = tickKey(kind, period);
  return useMutation({
    ...queueable('goals.tick', goalsScope(kind, period)),
    mutationKey,
    mutationFn: goalFns.tick,
    onMutate: ({ id, done }) => changeCache<GoalView[]>(client, key, (goals) => withDone(goals, id, done)),
    onError: (_error, { id, done }) => {
      client.setQueryData<GoalView[]>(key, (goals) => goals && withDone(goals, id, !done));
      toast(tr(messages).tickFailed, 'error');
    },
    onSettled: () =>
      afterLastMutation(client, mutationKey, () => {
        refresh(client, key);
        refresh(client, ['home']);
      }),
  });
}

/**
 * Adding or editing a goal reloads its period and Home, whether or not it worked, so both show what the server holds.
 * While a tick on this period is waiting for its answer the reload would show the row un-ticked, so it is left to that
 * tick's last settle, which reloads the same period and Home. A tick on another period does not matter here: it only
 * touches its own list, and its settle reloads Home again.
 */
function useRefreshGoals(kind: GoalKind, period: string) {
  const client = useQueryClient();
  return async () => {
    await Promise.resolve();
    if (client.isMutating({ mutationKey: tickKey(kind, period) }) > 0) return;
    refresh(client, goalKeys.period(kind, period));
    refresh(client, ['home']);
  };
}

export function useAddGoal(kind: GoalKind, period: string) {
  const refreshGoals = useRefreshGoals(kind, period);
  return useMutation({
    ...queueable('goals.add', goalsScope(kind, period)),
    mutationFn: goalFns.add,
    onSettled: refreshGoals,
  });
}

/** `registryId` only says how a queued change is named while it waits: an edit, or a progress update. */
export function useUpdateGoal(
  kind: GoalKind,
  period: string,
  registryId: 'goals.edit' | 'goals.progress' = 'goals.edit',
) {
  const refreshGoals = useRefreshGoals(kind, period);
  return useMutation({
    ...queueable(registryId, goalsScope(kind, period)),
    mutationFn: goalFns.edit,
    onSettled: refreshGoals,
  });
}

/** The goals with the active ones in the order of `ids` (any the list does not name after them), archived ones last. */
function inOrder(goals: GoalView[], ids: string[]): GoalView[] {
  const active = goals.filter((goal) => !goal.archived);
  const byId = new Map(active.map((goal) => [goal.id, goal]));
  const named = ids.flatMap((id) => byId.get(id) ?? []);
  return [...named, ...active.filter((goal) => !ids.includes(goal.id)), ...goals.filter((goal) => goal.archived)];
}

/**
 * Saves the order of a period's active goals (`ids` is exactly those goals, in the new order). The list shows the new
 * order at once. A failure is reported here, so it outlives the page. When a save fails and no other one is waiting,
 * the order from before the first of the overlapping saves comes back, and only the order: whatever else changed in
 * the list meanwhile, such as a tick, stays. While another save is waiting, the cache is left to it. The list loads
 * again once the last save is over.
 */
export function useReorderGoals(kind: GoalKind, period: string) {
  const client = useQueryClient();
  const toast = useToast();
  const refreshGoals = useRefreshGoals(kind, period);
  const key = goalKeys.period(kind, period);
  const mutationKey = ['goals', 'reorder', kind, period];
  // The order of the active goals before the first of the saves that overlap.
  const before = useRef<string[] | undefined>(undefined);
  return useMutation({
    ...queueable('goals.reorder', goalsScope(kind, period)),
    mutationKey,
    mutationFn: goalFns.reorder,
    onMutate: async ({ ids }) => {
      const { previous } = await changeCache<GoalView[]>(client, key, (goals) => inOrder(goals, ids));
      before.current ??= previous?.filter((goal) => !goal.archived).map((goal) => goal.id);
    },
    onError: async () => {
      toast(tr(messages).orderFailed, 'error');
      // This save still counts as pending here, so 1 means no other save is waiting for its answer.
      await Promise.resolve();
      const order = before.current;
      if (client.isMutating({ mutationKey }) <= 1 && order !== undefined) {
        client.setQueryData<GoalView[]>(key, (goals) => goals && inOrder(goals, order));
      }
    },
    onSettled: () =>
      afterLastMutation(client, mutationKey, () => {
        before.current = undefined;
        void refreshGoals();
      }),
  });
}

/**
 * Copies an unfinished goal to the next period. The list and Home reload, whether or not it worked. Once the copy
 * exists the next period reloads, and so does Home: a goal moved from a past period into the current one shows on its
 * tile.
 */
export function useMoveGoal(kind: GoalKind, period: string) {
  const client = useQueryClient();
  const refreshGoals = useRefreshGoals(kind, period);
  return useMutation({
    scope: { id: goalsScope(kind, period) },
    mutationFn: (id: string) => api<GoalView>(`/api/goals/${id}/move`, { method: 'POST' }),
    onSuccess: () => {
      refresh(client, goalKeys.period(kind, nextPeriod(kind, period)));
      refresh(client, ['home']);
    },
    onSettled: refreshGoals,
  });
}
