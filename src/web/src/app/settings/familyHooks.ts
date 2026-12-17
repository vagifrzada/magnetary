import type { FamilyMember, FamilyPatch, LinkCreated } from '@magnetary/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';

const FAMILY_KEY = ['admin', 'users'] as const;

/** Everyone with an account, for the admin. */
export function useFamily() {
  return useQuery({ queryKey: FAMILY_KEY, queryFn: () => api<FamilyMember[]>('/api/admin/users') });
}

/** Makes a link that lets one new person join. */
export function useCreateInvite() {
  return useMutation({ mutationFn: () => api<LinkCreated>('/api/admin/invites', { method: 'POST' }) });
}

/** Makes a link that lets one member choose a new password. */
export function useCreateResetLink() {
  return useMutation({
    mutationFn: (userId: string) => api<LinkCreated>(`/api/admin/users/${userId}/reset-link`, { method: 'POST' }),
  });
}

/** Turns a member off (they are logged out and cannot log in) or back on. */
export function useSetMemberDisabled() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, disabled }: { userId: string } & FamilyPatch) =>
      api<void>(`/api/admin/users/${userId}`, { method: 'PATCH', body: { disabled } }),
    onSettled: () => client.invalidateQueries({ queryKey: FAMILY_KEY }),
  });
}
