import type { GoalCreate, GoalKind, GoalPatch, GoalView } from '@magnetary/shared';
import { api } from '../../lib/api';
import { tr } from '../../lib/i18n';
import { defineOfflineMutation, type OfflineMutation } from '../types';
import { messages } from './messages';

/** `title` only names the goal in the lists of waiting and refused changes; it is not sent. */
export type TickGoalVariables = { id: string; done: boolean; title: string };
export type UpdateGoalVariables = { id: string; patch: GoalPatch; title: string };
export type ReorderGoalsVariables = { kind: GoalKind; period: string; ids: string[] };

const addGoal = {
  fn: (body) => api<GoalView>('/api/goals', { method: 'POST', body }),
  describe: ({ title }) => tr(messages).offlineAddGoal(title),
} satisfies OfflineMutation<GoalCreate>;

const editGoal = {
  fn: ({ id, patch }) => api<GoalView>(`/api/goals/${id}`, { method: 'PATCH', body: patch }),
  describe: ({ title }) => tr(messages).offlineEditGoal(title),
} satisfies OfflineMutation<UpdateGoalVariables>;

const tickGoal = {
  fn: ({ id, done }) => api<GoalView>(`/api/goals/${id}`, { method: 'PATCH', body: { done } }),
  describe: ({ title, done }) => tr(messages).offlineTickGoal(title, done),
} satisfies OfflineMutation<TickGoalVariables>;

const progressGoal = {
  fn: editGoal.fn,
  describe: ({ title }) => tr(messages).offlineProgress(title),
} satisfies OfflineMutation<UpdateGoalVariables>;

const reorderGoals = {
  fn: ({ kind, period, ids }) => api<void>('/api/goals/reorder', { method: 'POST', body: { kind, period, ids } }),
  describe: () => tr(messages).offlineReorderGoals,
} satisfies OfflineMutation<ReorderGoalsVariables>;

export const goalsOffline = {
  'goals.add': defineOfflineMutation(addGoal),
  'goals.edit': defineOfflineMutation(editGoal),
  'goals.tick': defineOfflineMutation(tickGoal),
  'goals.progress': defineOfflineMutation(progressGoal),
  'goals.reorder': defineOfflineMutation(reorderGoals),
};

/** The hooks call these as their `mutationFn`s, so a change replayed after a restart runs exactly the same code. */
export const goalFns = {
  add: addGoal.fn,
  edit: editGoal.fn,
  tick: tickGoal.fn,
  reorder: reorderGoals.fn,
};
