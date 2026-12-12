import type { GoalCreate, GoalKind, GoalPatch, GoalView } from '@board/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../../components/Toast';
import { api } from '../../lib/api';
import { changeCache, refresh } from '../../lib/queries';

export const goalKeys = {
  all: ['goals'] as const,
  period: (kind: GoalKind, period: string) => ['goals', kind, period] as const,
};

/** A period's goals, archived ones included: the page shows those in their own group. */
export const goalsUrl = (kind: GoalKind, period: string) => `/api/goals?kind=${kind}&period=${period}&all=1`;

/* Another period's goals must never stand in for this one while it loads, so it opts out of keepPreviousData. */
export function useGoals(kind: GoalKind, period: string) {
  return useQuery({
    queryKey: goalKeys.period(kind, period),
    queryFn: () => api<GoalView[]>(goalsUrl(kind, period)),
    placeholderData: undefined,
  });
}

const TICK_KEY = ['goals', 'tick'];

const withDone = (goals: GoalView[], id: string, done: boolean) =>
  goals.map((goal) => (goal.id === id ? { ...goal, done } : goal));

/**
 * Ticks or unticks a goal. The row flips at once. If saving fails only that goal flips back, so ticks that overlap never
 * undo each other, and the toast is shown here so it outlives the row. The list and Home reload once the last tick is over.
 */
export function useTickGoal(kind: GoalKind, period: string) {
  const client = useQueryClient();
  const toast = useToast();
  const key = goalKeys.period(kind, period);
  return useMutation({
    mutationKey: TICK_KEY,
    mutationFn: ({ id, done }: { id: string; done: boolean }) =>
      api<GoalView>(`/api/goals/${id}`, { method: 'PATCH', body: { done } }),
    onMutate: ({ id, done }) => changeCache<GoalView[]>(client, key, (goals) => withDone(goals, id, done)),
    onError: (_error, { id, done }) => {
      client.setQueryData<GoalView[]>(key, (goals) => goals && withDone(goals, id, !done));
      toast('Couldn’t update the goal. Try again.');
    },
    onSettled: () => {
      // Not returned, so this tick can finish while the check waits a beat: ticks that settle in the same microtask
      // drain are then all done but the last one. This tick still counts as pending when the check runs, so 1 means
      // no other tick is waiting for its answer.
      void Promise.resolve().then(() => {
        if (client.isMutating({ mutationKey: TICK_KEY }) > 1) return;
        refresh(client, key);
        refresh(client, ['home']);
      });
    },
  });
}

/**
 * Adding or editing a goal reloads its period and Home, whether or not it worked, so both show what the server holds.
 * While a tick is waiting for its answer the reload would show the row un-ticked, so it is left to that tick's last
 * settle, which reloads the same period and Home.
 */
function useRefreshGoals(kind: GoalKind, period: string) {
  const client = useQueryClient();
  return async () => {
    await Promise.resolve();
    if (client.isMutating({ mutationKey: TICK_KEY }) > 0) return;
    refresh(client, goalKeys.period(kind, period));
    refresh(client, ['home']);
  };
}

export function useAddGoal(kind: GoalKind, period: string) {
  const refreshGoals = useRefreshGoals(kind, period);
  return useMutation({
    mutationFn: (body: GoalCreate) => api<GoalView>('/api/goals', { method: 'POST', body }),
    onSettled: refreshGoals,
  });
}

export function useUpdateGoal(kind: GoalKind, period: string) {
  const refreshGoals = useRefreshGoals(kind, period);
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: GoalPatch }) =>
      api<GoalView>(`/api/goals/${id}`, { method: 'PATCH', body: patch }),
    onSettled: refreshGoals,
  });
}
