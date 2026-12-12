import type {
  AnalyticsView,
  BillCreate,
  BillDetailView,
  BillMonthPay,
  BillPatch,
  BillView,
  ChecklistItem,
  DisplayCurrency,
} from '@board/shared';
import { useMutation, useQuery, useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { changeCache, invalidateMoney, queryKeys, refresh } from '../../lib/queries';

export const expensesKeys = {
  analytics: (month: string, currency: DisplayCurrency) => ['analytics', month, currency] as const,
  bills: (all: boolean) => ['bills', all ? 'all' : 'active'] as const,
  bill: (id: string) => ['bill', id] as const,
};

/**
 * One month's charts in one currency. While the other currency loads, the same month's old answer stays (it carries its
 * own currency); another month's answer never stands in.
 */
export function useAnalytics(month: string, currency: DisplayCurrency, enabled: boolean) {
  return useQuery({
    queryKey: expensesKeys.analytics(month, currency),
    queryFn: () => api<AnalyticsView>(`/api/expenses/analytics?month=${month}&currency=${currency}`),
    enabled,
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[1] === month ? previous : undefined),
  });
}

/* Last month's bills must not stand in for this month's either. */
export function useChecklist(month: string) {
  return useQuery({
    queryKey: queryKeys.checklist(month),
    queryFn: () => api<ChecklistItem[]>(`/api/expenses/bills/checklist?month=${month}`),
    placeholderData: undefined,
  });
}

/** The active bills, or with `all` the archived ones too. */
export function useBills(all = false) {
  return useQuery({
    queryKey: expensesKeys.bills(all),
    queryFn: () => api<BillView[]>(`/api/expenses/bills${all ? '?all=1' : ''}`),
  });
}

/** One bill with every month it was paid. */
export function useBill(id: string) {
  return useQuery({
    queryKey: expensesKeys.bill(id),
    queryFn: () => api<BillDetailView>(`/api/expenses/bills/${id}`),
    // Another bill's page must never stand in for this one while it loads.
    placeholderData: undefined,
  });
}

/** A bill's change reaches the lists, its page, the months it joins and Home's tiles (a new bill joins this month). */
function refreshBills(client: QueryClient, id?: string): void {
  const keys = [
    ['bills'],
    ...(id === undefined ? [] : [expensesKeys.bill(id)]),
    ['bills-month'],
    ['checklist'],
    ['home'],
  ];
  for (const queryKey of keys) {
    void client.invalidateQueries({ queryKey });
  }
}

export function useCreateBill() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: BillCreate) => api<BillView>('/api/expenses/bills', { method: 'POST', body }),
    onSettled: (_view, _error, body) => refreshBills(client, body.id),
  });
}

/** Edits, switches on or off, archives or restores the bill. Its page shows the answer at once. */
export function usePatchBill(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (patch: BillPatch) => api<BillView>(`/api/expenses/bills/${id}`, { method: 'PATCH', body: patch }),
    onSuccess: (view) =>
      client.setQueryData<BillDetailView>(expensesKeys.bill(id), (detail) => detail && { ...detail, ...view }),
    onSettled: () => refreshBills(client, id),
  });
}

/** Paying or unpaying a bill adds or removes a transaction, so the money reloads with the checklist. */
function refreshWithMoney(client: QueryClient, key: QueryKey): void {
  invalidateMoney(client);
  refresh(client, key);
}

export type PayBillInput = {
  billId: string;
  accountId: string;
  /** In the account's currency. Left out, the server converts the bill amount at today's rate. */
  amount?: string;
};

export function usePayBill(month: string) {
  const client = useQueryClient();
  const key = queryKeys.checklist(month);
  return useMutation({
    mutationFn: ({ billId, accountId, amount }: PayBillInput) => {
      const body: BillMonthPay = amount === undefined ? { month, accountId } : { month, accountId, amount };
      return api<ChecklistItem>(`/api/expenses/bills/${billId}/pay`, { method: 'POST', body });
    },
    // The answer is the bill's checklist row for this month, so the row can show it right away.
    onSuccess: (paid) =>
      client.setQueryData<ChecklistItem[]>(key, (items) =>
        items?.map((item) => (item.billId === paid.billId ? paid : item)),
      ),
    // Also after a failure: "already paid" means the list on screen is out of date.
    onSettled: () => refreshWithMoney(client, key),
  });
}

export function useUnpayBill(month: string) {
  const client = useQueryClient();
  const key = queryKeys.checklist(month);
  return useMutation({
    mutationFn: (billId: string) => api<void>(`/api/expenses/bills/${billId}/pay?month=${month}`, { method: 'DELETE' }),
    onMutate: (billId) =>
      changeCache<ChecklistItem[]>(client, key, (items) =>
        items.map((item) => (item.billId === billId ? { ...item, paid: null } : item)),
      ),
    onError: (_error, _billId, snapshot) => client.setQueryData(key, snapshot?.previous),
    onSettled: () => refreshWithMoney(client, key),
  });
}
