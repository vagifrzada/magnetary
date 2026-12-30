import type {
  TemplateCreate,
  TemplateDetailView,
  TemplateItemCreate,
  TemplateItemPatch,
  TemplateItemView,
  TemplatePatch,
  TemplateView,
} from '@magnetary/shared';
import { queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api';
import { tr } from '../../../lib/i18n';
import { afterLastMutation, changeCache } from '../../../lib/queries';
import { messages } from '../messages';

export const checklistKeys = {
  templates: (all: boolean) => ['templates', all ? 'all' : 'active'] as const,
  template: (id: string) => ['template', id] as const,
};

/** Changes to one template's items share a scope, so the server applies them in the order they were made. */
const templateScope = (id: string) => `template:${id}`;

export const templatesQuery = (all: boolean) =>
  queryOptions({
    queryKey: checklistKeys.templates(all),
    queryFn: () => api<TemplateView[]>(`/api/checklist/templates${all ? '?all=1' : ''}`),
  });

/** The active templates, or with `all` the archived ones too. */
export function useTemplates(all = false) {
  return useQuery({
    ...templatesQuery(all),
  });
}

export function useTemplate(id: string) {
  return useQuery({
    queryKey: checklistKeys.template(id),
    queryFn: () => api<TemplateDetailView>(`/api/checklist/templates/${id}`),
    // Another template's page must never stand in for this one while it loads.
    placeholderData: undefined,
  });
}

/** A template's change reaches the lists, its page, the days it fills and Home's tiles (a new template can join today). */
function refreshTemplates(client: QueryClient, id?: string): void {
  const keys = [['templates'], ['day'], ['home'], ...(id === undefined ? [] : [checklistKeys.template(id)])];
  for (const queryKey of keys) {
    void client.invalidateQueries({ queryKey });
  }
}

export function useCreateTemplate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: TemplateCreate) => api<TemplateDetailView>('/api/checklist/templates', { method: 'POST', body }),
    onSettled: (_view, _error, body) => refreshTemplates(client, body.id),
  });
}

/** Edits, switches on or off, archives or restores the template. Its page shows the answer at once. */
export function usePatchTemplate(id: string) {
  const client = useQueryClient();
  return useMutation({
    scope: { id: templateScope(id) },
    mutationFn: (patch: TemplatePatch) =>
      api<TemplateDetailView>(`/api/checklist/templates/${id}`, { method: 'PATCH', body: patch }),
    onSuccess: (view) => client.setQueryData(checklistKeys.template(id), view),
    onSettled: () => refreshTemplates(client, id),
  });
}

export function useAddTemplateItem(id: string) {
  const client = useQueryClient();
  return useMutation({
    scope: { id: templateScope(id) },
    mutationFn: (body: TemplateItemCreate) =>
      api<TemplateItemView>(`/api/checklist/templates/${id}/items`, { method: 'POST', body }),
    onSettled: () => refreshTemplates(client, id),
  });
}

/** Deletes the template, archived or not. Its page goes, so only the lists and the days reload. */
export function useDeleteTemplate(id: string) {
  const client = useQueryClient();
  return useMutation({
    scope: { id: templateScope(id) },
    mutationFn: () => api<void>(`/api/checklist/templates/${id}`, { method: 'DELETE' }),
    onSuccess: () => client.removeQueries({ queryKey: checklistKeys.template(id) }),
    onSettled: () => refreshTemplates(client),
  });
}

/** Deletes one item of the template. */
export function useDeleteTemplateItem(templateId: string) {
  const client = useQueryClient();
  return useMutation({
    scope: { id: templateScope(templateId) },
    mutationFn: (id: string) => api<void>(`/api/checklist/template-items/${id}`, { method: 'DELETE' }),
    onSettled: () => refreshTemplates(client, templateId),
  });
}

/** Edits one item of the template: its text and sub-items. */
export function usePatchTemplateItem(templateId: string) {
  const client = useQueryClient();
  return useMutation({
    scope: { id: templateScope(templateId) },
    mutationFn: ({ id, patch }: { id: string; patch: TemplateItemPatch }) =>
      api<TemplateItemView>(`/api/checklist/template-items/${id}`, { method: 'PATCH', body: patch }),
    onSettled: () => refreshTemplates(client, templateId),
  });
}

/**
 * Saves the order of the template's active items (`ids` is exactly those items, in the new order). The page shows
 * the new order at once. A failure is reported here, so it outlives the page. When a save fails and no other one is
 * waiting, the order from before the first of the overlapping saves comes back; while another is waiting, the cache
 * is left to it. The template loads again once the last save is over.
 */
export function useReorderTemplate(id: string) {
  const client = useQueryClient();
  const toast = useToast();
  const mutationKey = ['templates', 'reorder', id];
  // The template as it was before the first of the saves that overlap.
  const before = useRef<TemplateDetailView | undefined>(undefined);
  return useMutation({
    scope: { id: templateScope(id) },
    mutationKey,
    mutationFn: (ids: string[]) =>
      api<void>(`/api/checklist/templates/${id}/reorder`, { method: 'POST', body: { ids } }),
    onMutate: async (ids) => {
      const { previous } = await changeCache<TemplateDetailView>(client, checklistKeys.template(id), (template) => {
        const active = new Map(template.items.filter((item) => !item.archived).map((item) => [item.id, item]));
        const archived = template.items.filter((item) => item.archived);
        return { ...template, items: [...ids.flatMap((itemId) => active.get(itemId) ?? []), ...archived] };
      });
      before.current ??= previous;
    },
    onError: async () => {
      toast(tr(messages).saveOrderFailed, 'error');
      // This save still counts as pending here, so 1 means no other save is waiting for its answer.
      await Promise.resolve();
      if (client.isMutating({ mutationKey }) <= 1 && before.current !== undefined) {
        client.setQueryData(checklistKeys.template(id), before.current);
      }
    },
    onSettled: () =>
      afterLastMutation(client, mutationKey, () => {
        before.current = undefined;
        refreshTemplates(client, id);
      }),
  });
}
