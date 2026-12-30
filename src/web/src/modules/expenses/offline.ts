import { formatMoney, monthOf, type BillPay, type MonthBillView, type OneOffBillCreate } from '@magnetary/shared';
import { api, ApiError } from '../../lib/api';
import { formatMonthName } from '../../lib/format';
import { tr } from '../../lib/i18n';
import { zoneDate } from '../../lib/today';
import { noteBase, noteSaved } from '../../offline';
import { defineOfflineMutation } from '../types';
import { messages } from './messages';

export type PayBillInput = {
  month: string;
  bill: MonthBillView;
  accountId: string;
  /** In the account's currency. Left out, the server converts the bill amount at today's rate. */
  amount?: string;
  /** The day it was marked paid. */
  paidOn: string;
};
export type RowInput = { month: string; bill: MonthBillView };
export type AddOneOffInput = { month: string; body: OneOffBillCreate };
export type MonthNoteInput = {
  month: string;
  body: string;
  /** The note's `noteUpdatedAt` in the cache when the save was made (null: no note). */
  base: string | null;
  keepalive?: boolean;
};

/**
 * Pays a stored row; a preview is paid through its bill and month, which stores the month's list first. The server dates
 * the payment itself, so the day is only sent when the change waited past it; a bill whose month had ended when it was
 * paid keeps its due date, as the server gives it.
 */
export function payBill({ month, bill, accountId, amount, paidOn }: PayBillInput) {
  const late = paidOn !== zoneDate() && monthOf(bill.dueDate) >= monthOf(paidOn);
  const body: BillPay = { accountId, ...(amount !== undefined && { amount }), ...(late && { date: paidOn }) };
  const path = bill.preview
    ? `/api/expenses/months/${month}/bills/${bill.billId}/pay`
    : `/api/expenses/month-bills/${bill.id}/pay`;
  return api<MonthBillView>(path, { method: 'POST', body });
}

export function unpayBill({ bill }: RowInput) {
  return api<void>(`/api/expenses/month-bills/${bill.id}/pay`, { method: 'DELETE' });
}

/** Takes a bill off the month; a preview is removed through its bill and month. A row already gone counts as removed. */
export async function removeBill({ month, bill }: RowInput): Promise<void> {
  const path = bill.preview
    ? `/api/expenses/months/${month}/bills/${bill.billId}`
    : `/api/expenses/month-bills/${bill.id}`;
  try {
    await api<void>(path, { method: 'DELETE' });
  } catch (error) {
    if (bill.preview || !(error instanceof ApiError && error.status === 404)) throw error;
  }
}

export function addOneOff({ month, body }: AddOneOffInput) {
  return api<MonthBillView>(`/api/expenses/months/${month}/bills`, { method: 'POST', body });
}

/** Saves the month's note; the answer is the note's new `updatedAt` (null when it was emptied). */
export async function saveNote({ month, body, base, keepalive }: MonthNoteInput) {
  const key = `month:${month}`;
  const sent = noteBase(key, base);
  const result = await api<{ updatedAt: string | null } | undefined>(`/api/expenses/months/${month}/note`, {
    method: 'PUT',
    body: sent === undefined ? { body } : { body, baseUpdatedAt: sent },
    keepalive,
  });
  noteSaved(key, sent, result?.updatedAt ?? null);
  return result;
}

/** The changes offline mode may queue (`WebModule.offline`); a bill's template changes need a connection. */
export const expensesOffline = {
  'expenses.payBill': defineOfflineMutation({
    fn: payBill,
    describe: ({ bill, amount }: PayBillInput) =>
      tr(messages).queuedPay(
        bill.name,
        amount ?? (bill.amountMinor === null ? '' : formatMoney(bill.amountMinor, bill.currency)),
      ),
  }),
  'expenses.unpayBill': defineOfflineMutation({
    fn: unpayBill,
    describe: ({ bill }: RowInput) => tr(messages).queuedUnpay(bill.name),
  }),
  'expenses.removeBill': defineOfflineMutation({
    fn: removeBill,
    describe: ({ month, bill }: RowInput) => tr(messages).queuedRemove(bill.name, formatMonthName(month)),
  }),
  'expenses.addOneOffBill': defineOfflineMutation({
    fn: addOneOff,
    describe: ({ month, body }: AddOneOffInput) => tr(messages).queuedAdd(body.name, formatMonthName(month)),
  }),
  'expenses.saveMonthNote': defineOfflineMutation({
    fn: saveNote,
    describe: ({ month }: MonthNoteInput) => tr(messages).queuedNote(formatMonthName(month)),
    keep: ({ body }: MonthNoteInput) => body,
  }),
};
