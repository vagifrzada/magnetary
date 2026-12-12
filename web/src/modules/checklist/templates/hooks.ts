import type {
  TemplateCreate,
  TemplateDetailView,
  TemplateItemCreate,
  TemplateItemPatch,
  TemplateItemView,
  TemplatePatch,
  TemplateView,
} from '@board/shared';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api';
import { changeCache } from '../../../lib/queries';

export const checklistKeys = {
  templates: (all: boolean) => ['templates', all ? 'all' : 'active'] as const,
  template: (id: string) => ['template', id] as const,
};

/** The active templates, or with `all` the archived ones too. */
export function useTemplates(all = false) {
  return useQuery({
    queryKey: checklistKeys.templates(all),
    queryFn: () => api<TemplateView[]>(`/api/checklist/templates${all ? '?all=1' : ''}`),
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
    mutationFn: (patch: TemplatePatch) =>
      api<TemplateDetailView>(`/api/checklist/templates/${id}`, { method: 'PATCH', body: patch }),
    onSuccess: (view) => client.setQueryData(checklistKeys.template(id), view),
    onSettled: () => refreshTemplates(client, id),
  });
}

export function useAddTemplateItem(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: TemplateItemCreate) =>
      api<TemplateItemView>(`/api/checklist/templates/${id}/items`, { method: 'POST', body }),
    onSettled: () => refreshTemplates(client, id),
  });
}

/** Edits, archives or restores one item of the template. */
export function usePatchTemplateItem(templateId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: TemplateItemPatch }) =>
      api<TemplateItemView>(`/api/checklist/template-items/${id}`, { method: 'PATCH', body: patch }),
    onSettled: () => refreshTemplates(client, templateId),
  });
}

/**
 * Saves the order of the template's active items (`ids` is exactly those items, in the new order). The page shows
 * the new order at once. A failure is reported here, so it outlives the page, and nothing is put back by hand:
 * the template loads again once the last save is over, so moves that overlap never undo each other.
 */
export function useReorderTemplate(id: string) {
  const client = useQueryClient();
  const toast = useToast();
  const mutationKey = ['templates', 'reorder', id];
  return useMutation({
    mutationKey,
    mutationFn: (ids: string[]) =>
      api<void>(`/api/checklist/templates/${id}/reorder`, { method: 'POST', body: { ids } }),
    onMutate: (ids) =>
      changeCache<TemplateDetailView>(client, checklistKeys.template(id), (template) => {
        const active = new Map(template.items.filter((item) => !item.archived).map((item) => [item.id, item]));
        const archived = template.items.filter((item) => item.archived);
        return { ...template, items: [...ids.flatMap((itemId) => active.get(itemId) ?? []), ...archived] };
      }),
    onError: () => toast('Couldn’t save the order. Try again.'),
    onSettled: () => {
      // Not returned, so this save can finish while the check waits a beat. It still counts as pending when the
      // check runs, so 1 means no other save is waiting for its answer.
      void Promise.resolve().then(() => {
        if (client.isMutating({ mutationKey }) <= 1) refreshTemplates(client, id);
      });
    },
  });
}
