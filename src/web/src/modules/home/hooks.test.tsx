import type { HomeView } from '@magnetary/shared';
import { QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createQueryClient } from '../../lib/queryClient';
import { queryKeys } from '../../lib/queries';
import { ModulesProvider } from '../context';
import { webModules } from '../index';
import { useHome } from './hooks';

vi.mock('../../offline/connection', () => ({ useServerDown: () => true, serverDown: () => true }));

afterEach(() => onlineManager.setOnline(true));

it('shows the last Home on a new day while offline, without yesterday’s to-dos', () => {
  onlineManager.setOnline(false);
  const client = createQueryClient();
  const savedAt = Date.parse('2026-12-29T14:40:00Z');
  const tile = { ok: true, data: {} };
  const tiles = {
    'money-net-worth': tile,
    'checklist-today': tile,
    'checklist-note': tile,
    'checklist-greeting': tile,
  };
  const view = { today: '2026-12-29', currency: 'USD', tiles } as unknown as HomeView;
  client.setQueryData(queryKeys.home('USD', '2026-12-29'), view, { updatedAt: savedAt });

  const { result } = renderHook(() => useHome('USD', '2026-12-30'), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>
        <ModulesProvider modules={webModules}>{children}</ModulesProvider>
      </QueryClientProvider>
    ),
  });
  expect(Object.keys(result.current.data!.tiles)).toEqual(['money-net-worth']);
  expect(result.current.savedAt).toBe(savedAt);
});
