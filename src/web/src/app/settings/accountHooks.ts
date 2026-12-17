import type { MeView, PasswordChange, PlacesView, ProfilePatch, SessionsView } from '@magnetary/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';

const SESSIONS_KEY = ['account', 'sessions'] as const;

/** Your own profile changes: the answer carries the settings too, but the session gate reloads `me` itself. */
export function useSaveProfile() {
  return useMutation({
    mutationFn: (patch: ProfilePatch) => api<MeView>('/api/account/profile', { method: 'PATCH', body: patch }),
  });
}

/** Changes your password; the server logs every other device out. */
export function useChangePassword() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (change: PasswordChange) => api<void>('/api/account/password', { method: 'POST', body: change }),
    onSuccess: () => client.invalidateQueries({ queryKey: SESSIONS_KEY }),
  });
}

/** Where you are logged in, newest first. */
export function useSessions() {
  return useQuery({ queryKey: SESSIONS_KEY, queryFn: () => api<SessionsView>('/api/account/sessions') });
}

/** Logs one other device out. */
export function useEndSession() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/api/account/sessions/${id}`, { method: 'DELETE' }),
    onSettled: () => client.invalidateQueries({ queryKey: SESSIONS_KEY }),
  });
}

/** Logs every device out but this one. */
export function useEndOtherSessions() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>('/api/account/sessions', { method: 'DELETE' }),
    onSettled: () => client.invalidateQueries({ queryKey: SESSIONS_KEY }),
  });
}

/** Cities that match what was typed, from Open-Meteo's geocoding through the server. Asked only for 2+ characters. */
export function usePlaces(query: string) {
  return useQuery({
    queryKey: ['weather', 'places', query],
    queryFn: () => api<PlacesView>(`/api/weather/places?q=${encodeURIComponent(query)}`),
    enabled: query.length >= 2,
    staleTime: 5 * 60_000,
    retry: false,
  });
}
