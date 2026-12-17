import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '../../lib/queryClient';
import { jsonResponse, mockApi } from '../../test-utils';
import { CLAUDE_BILL } from './billFixtures';
import { useCreateBill, usePatchBill } from './hooks';

function setup() {
  const client = createQueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, invalidate, wrapper };
}

const invalidated = (invalidate: ReturnType<typeof setup>['invalidate']) =>
  invalidate.mock.calls.map(([filters]) => filters?.queryKey);

describe('useCreateBill', () => {
  it('reloads the lists, the months and Home, and not a bill page nobody has opened', async () => {
    mockApi({ 'POST /api/expenses/bills': jsonResponse(201, CLAUDE_BILL) });
    const { invalidate, wrapper } = setup();
    const { result } = renderHook(() => useCreateBill(), { wrapper });

    await act(() =>
      result.current.mutateAsync({
        id: CLAUDE_BILL.id,
        name: 'Claude',
        amount: '100.00',
        currency: 'USD',
        categoryId: CLAUDE_BILL.categoryId,
        accountId: null,
        schedule: { kind: 'monthly', day: 1 },
      }),
    );

    expect(invalidated(invalidate)).toEqual([['bills'], ['bills-month'], ['home']]);
  });
});

describe('usePatchBill', () => {
  it('names the bill it changes when it is called, and shows the answer on that bill’s page at once', async () => {
    mockApi({ 'PATCH /api/expenses/bills/bill-claude': jsonResponse(200, { ...CLAUDE_BILL, on: false }) });
    const { client, wrapper } = setup();
    client.setQueryData(['bill', 'bill-claude'], { ...CLAUDE_BILL, payments: [] });
    const { result } = renderHook(() => usePatchBill(), { wrapper });

    await act(() => result.current.mutateAsync({ id: 'bill-claude', patch: { on: false } }));

    expect(client.getQueryData(['bill', 'bill-claude'])).toMatchObject({ on: false, payments: [] });
  });
});
