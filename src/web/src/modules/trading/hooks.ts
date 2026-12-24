import {
  monthOf,
  type DisplayCurrency,
  type TradeCreate,
  type TradeView,
  type TradingMonthView,
  type TradingPlanBody,
  type TradingPlanView,
  type TradingStatsKind,
  type TradingStatsView,
} from '@magnetary/shared';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { useToast } from '../../components/Toast';
import { api, ApiError, apiFile } from '../../lib/api';
import { tr } from '../../lib/i18n';
import { afterLastMutation, refresh } from '../../lib/queries';
import { messages } from './messages';

const ALL = ['trading'] as const;
const monthKey = (month: string) => [...ALL, 'month', month] as const;

/** One month's calendar. A currency switch keeps the old figures until the new ones come; another month never does. */
export function useTradingMonth(month: string, currency: DisplayCurrency) {
  return useQuery({
    queryKey: [...monthKey(month), currency],
    queryFn: () => api<TradingMonthView>(`/api/trading/months/${month}?currency=${currency}`),
    placeholderData: (previous) => (previous?.month === month ? previous : undefined),
  });
}

/** `period` is a month or a year key, null for all time. */
export function useTradingStats(kind: TradingStatsKind, period: string | null, currency: DisplayCurrency) {
  const query = new URLSearchParams({ kind, ...(period !== null && { period }), currency });
  return useQuery({
    queryKey: [...ALL, 'stats', kind, period, currency],
    queryFn: () => api<TradingStatsView>(`/api/trading/stats?${query}`),
    placeholderData: (previous) => (previous?.kind === kind && previous.period === period ? previous : undefined),
  });
}

/** A result or the plan changed: every month, the stats and Home show it. */
function refreshTrading(client: QueryClient) {
  refresh(client, ALL);
  refresh(client, ['home']);
}

/** An image on a result: on the server already, or `file`, picked in the form and not saved yet. */
export type Picture = { id: string; file?: Blob };

const imageKey = (id: string) => ['trade-image', id] as const;

/** An image's file. It never changes, so it is loaded once and let go some time after it was last on screen. */
export function useTradeImage({ id, file }: Picture) {
  return useQuery({
    queryKey: imageKey(id),
    queryFn: () => apiFile(`/api/trading/images/${id}`),
    enabled: file === undefined,
    staleTime: Infinity,
    gcTime: 10 * 60_000,
    // Never another image in its place while it loads.
    placeholderData: undefined,
  });
}

type TradeSave = { id: string; body: Omit<TradeCreate, 'id'>; pictures: Picture[] };

/**
 * Saves one form's result (`trade` when it is an edit), then takes off the images that were removed and sends the new
 * ones. What worked is remembered, so saving again after a failure goes on from there.
 */
export function useSaveTrade(trade: TradeView | null) {
  const client = useQueryClient();
  const stored = useRef({ trade: trade !== null, images: new Set(trade?.imageIds) });
  return useMutation({
    mutationFn: async ({ id, body, pictures }: TradeSave) => {
      const path = `/api/trading/trades/${id}`;
      const { images } = stored.current;
      if (stored.current.trade) await api<TradeView>(path, { method: 'PATCH', body });
      else await api<TradeView>('/api/trading/trades', { method: 'POST', body: { id, ...body } });
      stored.current.trade = true;
      for (const image of [...images]) {
        if (pictures.some((picture) => picture.id === image)) continue;
        await api<void>(`/api/trading/images/${image}`, { method: 'DELETE' }).catch((error: unknown) => {
          // Gone already is as good.
          if (!(error instanceof ApiError && error.status === 404)) throw error;
        });
        images.delete(image);
      }
      // One after another, as they are listed in the order they arrive.
      for (const { id: image, file } of pictures) {
        if (file === undefined || images.has(image)) continue;
        await api(`${path}/images/${image}`, { method: 'PUT', body: file });
        client.setQueryData(imageKey(image), file);
        images.add(image);
      }
    },
    onSettled: () => refreshTrading(client),
  });
}

export function useDeleteTrade() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/api/trading/trades/${id}`, { method: 'DELETE' }),
    onSettled: () => refreshTrading(client),
  });
}

export function useSavePlan() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: TradingPlanBody) => api<TradingPlanView>('/api/trading/plan', { method: 'PUT', body }),
    onSettled: () => refreshTrading(client),
  });
}

/**
 * Saves a day's note. The cache holds the text at once, so a day opened again shows it. The month loads again after the
 * last save, which also brings back a load the save cut short.
 */
export function useSaveTradingNote() {
  const client = useQueryClient();
  const toast = useToast();
  const mutationKey = [...ALL, 'note'];
  return useMutation({
    mutationKey,
    scope: { id: 'trading-notes' },
    mutationFn: ({ date, body, keepalive }: { date: string; body: string; keepalive?: boolean }) =>
      api<void>(`/api/trading/days/${date}/note`, { method: 'PUT', body: { body }, keepalive }),
    onMutate: async ({ date, body }) => {
      const queryKey = monthKey(monthOf(date));
      await client.cancelQueries({ queryKey });
      client.setQueriesData<TradingMonthView>({ queryKey }, (view) => {
        if (view === undefined) return view;
        const others = view.notes.filter((note) => note.date !== date);
        return { ...view, notes: body === '' ? others : [...others, { date, body }] };
      });
    },
    onError: () => toast(tr(messages).noteFailed, 'error'),
    onSettled: (_answer, _error, { date }) =>
      afterLastMutation(client, mutationKey, () => refresh(client, monthKey(monthOf(date)))),
  });
}
