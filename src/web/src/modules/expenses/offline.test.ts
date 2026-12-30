import type { MonthBillView } from '@magnetary/shared';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../test-utils';
import { setAppTimeZone } from '../../lib/today';
import { payBill } from './offline';

const bill = (dueDate: string) => ({ id: 'row', billId: 'bill', dueDate, preview: false }) as MonthBillView;

beforeEach(() => {
  setAppTimeZone('Asia/Baku');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-30T09:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each([
  ['synced later: the day it was paid', '2026-12-05', '2026-12-28', '2026-12-28'],
  ['sent the same day: the server’s own date', '2026-12-05', '2026-12-30', undefined],
  ['a bill of an ended month: its due date, which the server gives', '2026-11-05', '2026-12-28', undefined],
])('dates a paid bill, %s', async (_name, dueDate, paidOn, date) => {
  const fetchMock = vi.fn(async (_path: string, _init: RequestInit) => jsonResponse(201, {}));
  vi.stubGlobal('fetch', fetchMock);
  await payBill({ month: dueDate.slice(0, 7), bill: bill(dueDate), accountId: 'account', paidOn });
  expect(JSON.parse(String(fetchMock.mock.calls[0]![1].body)).date).toBe(date);
});
