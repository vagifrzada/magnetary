import {
  MAX_TRADE_IMAGES,
  monthOf,
  type DisplayCurrency,
  type PeriodKind,
  type SetupCreate,
  type SetupView,
  type TradeCreate,
  type TradeView,
  type TradingBalanceBody,
  type TradingMonthView,
  type TradingPlanBody,
  type TradingReviewView,
  type TradingStatsKind,
  type TradingStatsView,
} from '@magnetary/shared';
import {
  queryOptions,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useToast } from '../../components/Toast';
import { api, ApiError, apiFile } from '../../lib/api';
import { tr } from '../../lib/i18n';
import { usableImage } from '../../lib/images';
import { newId } from '../../lib/newId';
import { afterLastMutation, refresh } from '../../lib/queries';
import { messages } from './messages';

const ALL = ['trading'] as const;
const monthKey = (month: string) => [...ALL, 'month', month] as const;

export const tradingMonthQuery = (month: string, currency: DisplayCurrency) =>
  queryOptions({
    queryKey: [...monthKey(month), currency],
    queryFn: () => api<TradingMonthView>(`/api/trading/months/${month}?currency=${currency}`),
  });

/** One month's calendar. A currency switch keeps the old figures until the new ones come; another month never does. */
export function useTradingMonth(month: string, currency: DisplayCurrency) {
  return useQuery({
    ...tradingMonthQuery(month, currency),
    placeholderData: (previous) => (previous?.month === month ? previous : undefined),
  });
}

export const tradingStatsQuery = (kind: TradingStatsKind, period: string | null, currency: DisplayCurrency) => {
  const query = new URLSearchParams({ kind, ...(period !== null && { period }), currency });
  return queryOptions({
    queryKey: [...ALL, 'stats', kind, period, currency],
    queryFn: () => api<TradingStatsView>(`/api/trading/stats?${query}`),
  });
};

/** `period` is a month or a year key, null for all time. */
export function useTradingStats(kind: TradingStatsKind, period: string | null, currency: DisplayCurrency) {
  return useQuery({
    ...tradingStatsQuery(kind, period, currency),
    placeholderData: (previous) => (previous?.kind === kind && previous.period === period ? previous : undefined),
  });
}

const REVIEWS = [...ALL, 'review'] as const;
const reviewPath = (kind: PeriodKind, period: string, currency: DisplayCurrency) =>
  `/api/trading/reviews?${new URLSearchParams({ kind, period, currency })}`;

export const tradingReviewQuery = (kind: PeriodKind, period: string, currency: DisplayCurrency) =>
  queryOptions({
    queryKey: [...REVIEWS, kind, period, currency],
    queryFn: () => api<TradingReviewView>(reviewPath(kind, period, currency)),
  });

/** A period's figures and the last review made of it. */
export function useTradingReview(kind: PeriodKind, period: string, currency: DisplayCurrency) {
  return useQuery({
    ...tradingReviewQuery(kind, period, currency),
    placeholderData: (previous) => (previous?.kind === kind && previous.period === period ? previous : undefined),
  });
}

/**
 * Has the assistant review the period, in place of its last review. `making` stays true when the page is left and opened
 * again. The server finishes and keeps the review even when its answer gets lost, so a failure looks for it again.
 */
export function useMakeReview(kind: PeriodKind, period: string, currency: DisplayCurrency) {
  const client = useQueryClient();
  const toast = useToast();
  const mutationKey = [...ALL, 'make-review', kind, period];
  const { mutate } = useMutation({
    mutationKey,
    mutationFn: () => api<TradingReviewView>(reviewPath(kind, period, currency), { method: 'POST', timeoutMs: null }),
    onSuccess: (view) => client.setQueryData([...REVIEWS, view.kind, view.period, view.currency], view),
    onError: (error) => {
      const t = tr(messages);
      const code = error instanceof ApiError ? error.code : null;
      toast(code === 'llm_limit_reached' ? t.assistantLimit : t.reviewFailed, 'error');
    },
    onSettled: () => refresh(client, [...REVIEWS, kind, period]),
  });
  return { make: () => mutate(), making: useIsMutating({ mutationKey }) > 0 };
}

/** A result, the plan or the balance changed: every month, the stats and Home show it. */
function refreshTrading(client: QueryClient) {
  refresh(client, ALL);
  refresh(client, ['home']);
}

/** An image on a result: one it had already, or `file`, picked in the form, with how its upload goes until it is done. */
export type Picture = { id: string; file?: Blob; upload?: 'sending' | 'failed' };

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

type Picked = { id: string; file: Blob };

/**
 * The images of one form. A new one is sent as soon as it is picked, so a save only names it and is over at once. The
 * server lets go of the ones that no result took within a day.
 */
export function usePictures(stored: string[]) {
  const client = useQueryClient();
  const [pictures, setPictures] = useState<Picture[]>(() => stored.map((id) => ({ id })));
  // What `pictures` holds by now, for work that began some renders ago.
  const latest = useRef(pictures);
  const reading = useRef<Promise<unknown>>(Promise.resolve());
  const uploads = useRef(new Map<string, Promise<unknown>>());
  const { mutateAsync } = useMutation({
    // One after another, as they are listed in the order they arrive.
    scope: { id: 'trade-images' },
    mutationFn: ({ id, file }: Picked) =>
      api<{ id: string }>(`/api/trading/images/${id}`, { method: 'PUT', body: file }),
    onSuccess: (_answer, { id, file }) => client.setQueryData(imageKey(id), file),
  });

  function change(next: Picture[]) {
    latest.current = next;
    setPictures(next);
  }

  function send({ id, file }: Picked) {
    const mark = (upload: Picture['upload']) =>
      change(latest.current.map((picture) => (picture.id === id ? { id, file, upload } : picture)));
    mark('sending');
    const upload = mutateAsync({ id, file });
    uploads.current.set(id, upload);
    upload.then(
      () => mark(undefined),
      () => mark('failed'),
    );
  }

  async function read(files: Blob[]): Promise<'unusable' | 'too_many' | null> {
    const usable = (await Promise.all(files.map(usableImage))).filter((file) => file !== null);
    const room = Math.max(0, MAX_TRADE_IMAGES - latest.current.length);
    const picked = usable.slice(0, room).map((file) => ({ id: newId(), file }));
    change([...latest.current, ...picked]);
    picked.forEach(send);
    if (usable.length < files.length) return 'unusable';
    return usable.length > room ? 'too_many' : null;
  }

  return {
    pictures,
    /** Adds and sends the files; says what was wrong when some were left out. */
    add(files: Blob[]) {
      const added = read(files);
      reading.current = Promise.all([reading.current, added]);
      return added;
    },
    remove: (id: string) => change(latest.current.filter((picture) => picture.id !== id)),
    /** The ids to save, once every upload is done. One that failed is tried once more, and throws if it fails again. */
    async ready(): Promise<string[]> {
      await reading.current;
      for (const { id, file, upload } of latest.current) if (file && upload === 'failed') send({ id, file });
      await Promise.all(latest.current.map(({ id }) => uploads.current.get(id)));
      return latest.current.map(({ id }) => id);
    },
    /** The server no longer has the picked ones to give (a day has passed, or another result took them): sends them anew. */
    sendAgain() {
      const renewed = latest.current.map(({ id, file }) => (file ? { id: newId(), file } : { id }));
      change(renewed);
      for (const { id, file } of renewed) if (file) send({ id, file });
    },
  };
}

type TradeSave = {
  id: string;
  body: Omit<TradeCreate, 'id' | 'imageIds'>;
  /** Waits for the images on their way and gives all of the result's. */
  images: () => Promise<string[]>;
};

/** Saves one form's result with its images, all or nothing; `trade` when it is an edit. */
export function useSaveTrade(trade: TradeView | null) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, body, images }: TradeSave) => {
      const imageIds = await images();
      if (trade === null)
        return api<TradeView>('/api/trading/trades', { method: 'POST', body: { id, ...body, imageIds } });
      return api<TradeView>(`/api/trading/trades/${id}`, { method: 'PATCH', body: { ...body, imageIds } });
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
    mutationFn: (body: TradingPlanBody) => api<void>('/api/trading/plan', { method: 'PUT', body }),
    onSettled: () => refreshTrading(client),
  });
}

/** Makes the balance what the exchange shows, after a deposit, a withdrawal or a fee that was never logged. */
export function useSetBalance() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: TradingBalanceBody) => api<void>('/api/trading/balance', { method: 'PUT', body }),
    onSettled: () => refreshTrading(client),
  });
}

const SETUPS = [...ALL, 'setups'] as const;

export const setupsQuery = () =>
  queryOptions({ queryKey: SETUPS, queryFn: () => api<SetupView[]>('/api/trading/setups') });

/** The positions kept from the calculator, newest first. */
export function useSetups() {
  return useQuery(setupsQuery());
}

export function useSaveSetup() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: SetupCreate) => api<SetupView>('/api/trading/setups', { method: 'POST', body }),
    onSettled: () => refresh(client, SETUPS),
  });
}

/** Deletes one setup, or every one of them with null. */
export function useDeleteSetup() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string | null) =>
      api<void>(`/api/trading/setups${id === null ? '' : `/${id}`}`, { method: 'DELETE' }),
    onSettled: () => refresh(client, SETUPS),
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
      afterLastMutation(client, mutationKey, () => {
        refresh(client, monthKey(monthOf(date)));
        // A review says when a note changed since.
        refresh(client, REVIEWS);
      }),
  });
}
