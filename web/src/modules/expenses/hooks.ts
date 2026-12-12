import type {
  AnalyticsView,
  BillCreate,
  BillDetailView,
  BillPatch,
  BillPay,
  BillView,
  DisplayCurrency,
  MonthBillView,
  MonthView,
  OneOffBillCreate,
} from '@board/shared';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useToast } from '../../components/Toast';
import { api, ApiError } from '../../lib/api';
import { formatMonthName } from '../../lib/format';
import { changeCache, invalidateMoney, refresh } from '../../lib/queries';

export const expensesKeys = {
  analytics: (month: string, currency: DisplayCurrency) => ['analytics', month, currency] as const,
  bills: (all: boolean) => ['bills', all ? 'all' : 'active'] as const,
  bill: (id: string) => ['bill', id] as const,
  month: (month: string) => ['bills-month', month] as const,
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

/** One month's bills and note. Another month's must never stand in for it while it loads. */
export function useMonth(month: string) {
  return useQuery({
    queryKey: expensesKeys.month(month),
    queryFn: () => api<MonthView>(`/api/expenses/months/${month}`),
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
  const keys = [['bills'], ...(id === undefined ? [] : [expensesKeys.bill(id)]), ['bills-month'], ['home']];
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

/** The month with one row changed. */
function withRow(month: MonthView, id: string, change: (row: MonthBillView) => MonthBillView): MonthView {
  return { ...month, bills: month.bills.map((row) => (row.id === id ? change(row) : row)) };
}

const byDueDateNameId = (a: MonthBillView, b: MonthBillView): number =>
  a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Pay, unpay and remove of one month share this key prefix, so each can tell whether another is still waiting for its
 * answer.
 */
const monthActionKey = (month: string, action: 'pay' | 'unpay' | 'remove') => ['bills-month', month, action] as const;

/** A month's change reaches its list and Home's bills tile. */
function refreshMonth(client: QueryClient, month: string): void {
  refresh(client, expensesKeys.month(month));
  refresh(client, ['home']);
}

/**
 * Reloads the month and Home's tile once no pay, unpay or removal of it is waiting for its answer, so a
 * removal that is still on its way is not undone by another action's reload. Not returned, so the action that calls it
 * can finish while the check waits a beat; until then it still counts as pending, so 1 means no other is waiting.
 */
function refreshMonthWhenIdle(client: QueryClient, month: string): void {
  void Promise.resolve().then(() => {
    if (client.isMutating({ mutationKey: expensesKeys.month(month) }) <= 1) refreshMonth(client, month);
  });
}

export type PayBillInput = {
  bill: MonthBillView;
  accountId: string;
  /** In the account's currency. Left out, the server converts the bill amount at today's rate. */
  amount?: string;
};

/** Pays a stored row; a preview is paid through its bill and month, which stores the month's list first. */
export function usePayBill(month: string) {
  const client = useQueryClient();
  return useMutation({
    mutationKey: monthActionKey(month, 'pay'),
    mutationFn: ({ bill, accountId, amount }: PayBillInput) => {
      const body: BillPay = amount === undefined ? { accountId } : { accountId, amount };
      const path = bill.preview
        ? `/api/expenses/months/${month}/bills/${bill.billId}/pay`
        : `/api/expenses/month-bills/${bill.id}/pay`;
      return api<MonthBillView>(path, { method: 'POST', body });
    },
    // The answer is the stored row, so the row can show it right away; a preview has no row yet and reloads instead.
    onSuccess: (paid, { bill }) => {
      if (bill.preview) return;
      client.setQueryData<MonthView>(expensesKeys.month(month), (view) => view && withRow(view, paid.id, () => paid));
    },
    // Also after a failure: "already paid" means the list on screen is out of date.
    onSettled: () => {
      invalidateMoney(client);
      refreshMonthWhenIdle(client, month);
    },
  });
}

/**
 * Unticks a paid row. The row shows it at once. If that fails, that one row goes back to paid and the others stay as
 * they are, so undos that overlap never undo each other, and the failure is reported here. The month reloads once the
 * last undo is over.
 */
export function useUnpayBill(month: string) {
  const client = useQueryClient();
  const toast = useToast();
  const key = expensesKeys.month(month);
  return useMutation({
    mutationKey: monthActionKey(month, 'unpay'),
    mutationFn: (bill: MonthBillView) => api<void>(`/api/expenses/month-bills/${bill.id}/pay`, { method: 'DELETE' }),
    onMutate: (bill) =>
      changeCache<MonthView>(client, key, (view) => withRow(view, bill.id, (row) => ({ ...row, paid: null }))),
    onError: (_error, bill) => {
      client.setQueryData<MonthView>(
        key,
        (view) => view && withRow(view, bill.id, (row) => ({ ...row, paid: bill.paid })),
      );
      toast('Couldn’t undo the payment. Try again.');
    },
    onSettled: () => {
      invalidateMoney(client);
      refreshMonthWhenIdle(client, month);
    },
  });
}

/** Adds a bill that belongs to this month only. */
export function useAddOneOffBill(month: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: OneOffBillCreate) =>
      api<MonthBillView>(`/api/expenses/months/${month}/bills`, { method: 'POST', body }),
    onSettled: () => refreshMonth(client, month),
  });
}

/**
 * Takes a bill off the month; a preview is removed through its bill and month. The row goes at once. If that fails,
 * that one row comes back and the others stay as they are, and the failure is reported here, so it outlives the row.
 * A row that is already gone counts as removed. The month reloads once the last removal is over, whatever came of it:
 * acting on a preview stores the month, so what is on screen is out of date either way.
 */
export function useRemoveMonthBill(month: string) {
  const client = useQueryClient();
  const toast = useToast();
  const key = expensesKeys.month(month);
  return useMutation({
    mutationKey: monthActionKey(month, 'remove'),
    mutationFn: async (bill: MonthBillView) => {
      const path = bill.preview
        ? `/api/expenses/months/${month}/bills/${bill.billId}`
        : `/api/expenses/month-bills/${bill.id}`;
      try {
        await api<void>(path, { method: 'DELETE' });
      } catch (error) {
        if (bill.preview || !(error instanceof ApiError && error.status === 404)) throw error;
      }
    },
    onMutate: (bill) =>
      changeCache<MonthView>(client, key, (view) => ({
        ...view,
        bills: view.bills.filter((row) => row.id !== bill.id),
      })),
    onSuccess: () => toast(`Removed from ${formatMonthName(month)}`),
    onError: (error, bill) => {
      client.setQueryData<MonthView>(
        key,
        (view) =>
          view && { ...view, bills: [...view.bills.filter((row) => row.id !== bill.id), bill].sort(byDueDateNameId) },
      );
      // A bill paid since the list was loaded can't be removed; the reload shows it paid.
      toast(
        error instanceof ApiError && error.code === 'bill_paid'
          ? 'That bill is paid. Mark it unpaid first.'
          : 'Couldn’t remove the bill. Try again.',
      );
    },
    onSettled: () => refreshMonthWhenIdle(client, month),
  });
}

/** Saves the month's note. A page that opens again shows the cached month first, so the cache holds the saved note. */
export function useSaveMonthNote(month: string) {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ body, keepalive }: { body: string; keepalive?: boolean }) =>
      api<void>(`/api/expenses/months/${month}/note`, { method: 'PUT', body: { body }, keepalive }),
    onSuccess: (_result, { body }) => {
      client.setQueryData<MonthView>(expensesKeys.month(month), (view) => view && { ...view, note: body });
      refreshMonth(client, month);
    },
    // Here, not per call: a save sent as the note goes away has no component left to report it.
    onError: () => toast('Couldn’t save the note. Try again.'),
  });
}
