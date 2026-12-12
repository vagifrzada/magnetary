import type { GoalKind, GoalView } from '@board/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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

/** Ticks or unticks a goal. The row flips at once and goes back if saving fails; Home's tile reloads either way. */
export function useTickGoal(kind: GoalKind, period: string) {
  const client = useQueryClient();
  const key = goalKeys.period(kind, period);
  return useMutation({
    mutationFn: ({ id, done }: { id: string; done: boolean }) =>
      api<GoalView>(`/api/goals/${id}`, { method: 'PATCH', body: { done } }),
    onMutate: ({ id, done }) =>
      changeCache<GoalView[]>(client, key, (goals) => goals.map((goal) => (goal.id === id ? { ...goal, done } : goal))),
    onError: (_error, _variables, snapshot) => client.setQueryData(key, snapshot?.previous),
    onSettled: () => {
      refresh(client, key);
      refresh(client, ['home']);
    },
  });
}
