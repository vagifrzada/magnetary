import {
  CHECKLIST_TILES,
  type DayItemView,
  type GreetingTile,
  type HomeView,
  type NoteTile,
  type TileResult,
  type TodayTile,
} from '@magnetary/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MotionConfig } from 'motion/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../../components/Toast';
import { MeProvider } from '../../../lib/me';
import { CurrencyProvider } from '../../../lib/currency';
import { createQueryClient } from '../../../lib/queryClient';
import { deferred, jsonResponse, ME_FIXTURE, mockApi, requestsTo, type Route } from '../../../test-utils';
import { ModulesProvider } from '../../context';
import { HomePage } from '../../home/HomePage';
import { dayItem } from '../checklistFixtures';
import { greetingTile } from './GreetingTile';
import { noteTile } from './NoteTile';
import { todayTile } from './TodayTile';

// The checklist tiles on Home. "Now" is Tuesday 2026-12-08, 13:00 in Baku.

const HOME = 'GET /api/home?currency=USD';
const patchOf = (id: string) => `PATCH /api/checklist/day-items/${id}`;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-08T09:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const item = (id: string, text: string, done = false, carriedFrom: string | null = null): DayItemView =>
  dayItem(id, text, { done, carriedFrom });

const ok = <T,>(data: T): TileResult => ({ ok: true, data });

/** Home as the server answers it for a day: the greeting counts what the Today tile lists. */
function homeView(items: DayItemView[], { date = '2026-12-08', note = { excerpt: '', more: false } } = {}): HomeView {
  const greeting: GreetingTile = { date, open: items.filter((i) => !i.done).length, total: items.length };
  const today: TodayTile = { date, items };
  const noteData: NoteTile = { date, ...note };
  return {
    today: date,
    currency: 'USD',
    tiles: {
      [CHECKLIST_TILES.greeting]: ok(greeting),
      [CHECKLIST_TILES.today]: ok(today),
      [CHECKLIST_TILES.note]: ok(noteData),
    },
  };
}

/** A Home route that keeps what a tick changes, as the server would, so a reload shows it. */
function homeServer(items: DayItemView[], options?: Parameters<typeof homeView>[1]) {
  let current = items;
  return {
    route: (() => jsonResponse(200, homeView(current, options))) as Route,
    tick(id: string, done: boolean) {
      current = current.map((i) => (i.id === id ? { ...i, done } : i));
    },
  };
}

/** Home, optionally with a button that takes it off the screen while the toast stays. */
function Shell({ leavable }: { leavable: boolean }) {
  const [onHome, setOnHome] = useState(true);
  return (
    <>
      {leavable && (
        <button type="button" onClick={() => setOnHome(false)}>
          Leave Home
        </button>
      )}
      {onHome && <HomePage />}
    </>
  );
}

function renderHome({ leavable = false } = {}) {
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retry: false } });
  render(
    <MeProvider me={ME_FIXTURE}>
      <QueryClientProvider client={client}>
        <CurrencyProvider>
          <MotionConfig reducedMotion="user">
            <ToastProvider>
              <ModulesProvider modules={[{ id: 'checklist', routes: [], tiles: [greetingTile, todayTile, noteTile] }]}>
                <MemoryRouter>
                  <Shell leavable={leavable} />
                </MemoryRouter>
              </ModulesProvider>
            </ToastProvider>
          </MotionConfig>
        </CurrencyProvider>
      </QueryClientProvider>
    </MeProvider>,
  );
  return client;
}

const today = () => screen.findByRole('region', { name: /^Today(,|$)/ });
const note = () => screen.findByRole('region', { name: 'Today’s note' });
const greeting = () => screen.findByRole('region', { name: 'Greeting' });

describe('the checklist tiles', () => {
  it('are Greeting, Today and Today’s note, in the places Home gives them', () => {
    expect(greetingTile).toMatchObject({ id: CHECKLIST_TILES.greeting, title: 'Greeting', order: 10, size: 'wide' });
    expect(todayTile).toMatchObject({ id: CHECKLIST_TILES.today, title: 'Today', order: 30, size: 'tall' });
    expect(noteTile).toMatchObject({ id: CHECKLIST_TILES.note, title: 'Today’s note', order: 90, size: 'half' });
  });

  it('greets by the Baku hour and says how many to-dos are left, with no link', async () => {
    mockApi({ [HOME]: jsonResponse(200, homeView([item('a', 'Gym'), item('b', 'Call'), item('c', 'Pay', true)])) });
    renderHome();

    const tile = await greeting();
    expect(within(tile).getByText('Good afternoon, Owner.')).toBeInTheDocument();
    expect(within(tile).getByText('Two things left today.')).toBeInTheDocument();
    expect(within(tile).getByText('Good afternoon, Owner.').parentElement).toHaveClass('text-[30px]', 'font-extrabold');
    expect(within(tile).queryByRole('link')).not.toBeInTheDocument();
    expect(tile).not.toHaveClass('bg-white');
  });

  it('says there is nothing on the list on an empty day', async () => {
    mockApi({ [HOME]: jsonResponse(200, homeView([])) });
    renderHome();

    expect(within(await greeting()).getByText('Nothing on today’s list yet.')).toBeInTheDocument();
  });

  it('lists the to-dos on butter with how many are done, and a carried one with where it came from', async () => {
    mockApi({
      [HOME]: jsonResponse(
        200,
        homeView([item('a', 'Renew domain', false, '2026-12-05'), item('b', 'Gym', true), item('c', 'Call')]),
      ),
    });
    renderHome();

    const tile = await screen.findByRole('region', { name: 'Today, 1 of 3 done' });
    expect(tile).toHaveClass('bg-butter');
    expect(within(tile).getByRole('link', { name: 'Today, 1 of 3 done' })).toHaveAttribute('href', '/checklist');
    expect(
      within(tile)
        .getAllByRole('checkbox')
        .map((box) => box.getAttribute('aria-checked')),
    ).toEqual(['false', 'true', 'false']);
    expect(within(tile).getByRole('checkbox', { name: 'Renew domain' })).toHaveAccessibleDescription('from Dec 5');
    expect(within(tile).queryByText(/See all/)).not.toBeInTheDocument();
  });

  it('shows eight items and See all 11', async () => {
    const items = Array.from({ length: 11 }, (_, n) => item(`i${n}`, `Task ${n + 1}`, n < 3));
    mockApi({ [HOME]: jsonResponse(200, homeView(items)) });
    renderHome();

    const tile = await screen.findByRole('region', { name: 'Today, 3 of 11 done' });
    expect(
      within(tile)
        .getAllByRole('checkbox')
        .map((box) => box.textContent),
    ).toEqual(items.slice(0, 8).map((i) => i.text));
    expect(within(tile).getByRole('link', { name: 'See all 11' })).toHaveAttribute('href', '/checklist');
  });

  it('says how to add a to-do when there is none', async () => {
    mockApi({ [HOME]: jsonResponse(200, homeView([])) });
    renderHome();

    const tile = await today();
    expect(within(tile).getByText('No to-dos yet. Add one on the Checklist page.')).toBeInTheDocument();
    expect(within(tile).queryByRole('checkbox')).not.toBeInTheDocument();
    expect(within(tile).getByRole('link', { name: 'Today' })).toHaveAttribute('href', '/checklist');
  });

  it('ticks an item at once and reloads Home', async () => {
    const user = userEvent.setup();
    const saving = deferred();
    const server = homeServer([item('gym', 'Gym'), item('call', 'Call')]);
    const fetchMock = mockApi({ [HOME]: server.route, [patchOf('gym')]: () => saving.promise });
    const client = renderHome();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    expect(within(await greeting()).getByText('Two things left today.')).toBeInTheDocument();

    await user.click(within(await today()).getByRole('checkbox', { name: 'Gym' }));

    // The save is still on its way, and the tile and the greeting already show the tick.
    await waitFor(() =>
      expect(
        within(screen.getByRole('region', { name: 'Today, 1 of 2 done' })).getByRole('checkbox', { name: 'Gym' }),
      ).toBeChecked(),
    );
    expect(within(await greeting()).getByText('One thing left today.')).toBeInTheDocument();
    expect(requestsTo(fetchMock, patchOf('gym'))).toEqual([{ done: true, on: '2026-12-08' }]);
    expect(requestsTo(fetchMock, HOME)).toHaveLength(1);

    server.tick('gym', true);
    saving.resolve(jsonResponse(200, item('gym', 'Gym', true)));

    await waitFor(() => expect(requestsTo(fetchMock, HOME)).toHaveLength(2));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['home'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['day', '2026-12-08'] });
    expect(within(await today()).getByRole('checkbox', { name: 'Gym' })).toBeChecked();
    expect(within(await greeting()).getByText('One thing left today.')).toBeInTheDocument();
  });

  it('unticks an item the same way', async () => {
    const user = userEvent.setup();
    const server = homeServer([item('gym', 'Gym', true), item('call', 'Call')]);
    const fetchMock = mockApi({
      [HOME]: server.route,
      [patchOf('gym')]: () => {
        server.tick('gym', false);
        return jsonResponse(200, item('gym', 'Gym'));
      },
    });
    renderHome();

    await user.click(within(await today()).getByRole('checkbox', { name: 'Gym' }));

    await waitFor(() => expect(requestsTo(fetchMock, patchOf('gym'))).toEqual([{ done: false, on: '2026-12-08' }]));
    expect(await screen.findByRole('region', { name: 'Today, 0 of 2 done' })).toBeInTheDocument();
  });

  it('puts the tick back and says so when saving fails', async () => {
    const user = userEvent.setup();
    const server = homeServer([item('gym', 'Gym'), item('call', 'Call')]);
    mockApi({ [HOME]: server.route, [patchOf('gym')]: jsonResponse(500, { error: 'internal' }) });
    renderHome();

    await user.click(within(await today()).getByRole('checkbox', { name: 'Gym' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Couldn’t update the to-do. Try again.');
    await waitFor(() =>
      expect(
        within(screen.getByRole('region', { name: 'Today, 0 of 2 done' })).getByRole('checkbox', { name: 'Gym' }),
      ).not.toBeChecked(),
    );
    expect(within(await greeting()).getByText('Two things left today.')).toBeInTheDocument();
  });

  describe('when several ticks overlap', () => {
    const failed = jsonResponse(500, { error: 'internal' });

    /** Home answers once; every reload after that hangs, so the screen shows what the cache holds. */
    function homeOnce(items: DayItemView[]) {
      let calls = 0;
      const never = deferred();
      return (() => (++calls === 1 ? jsonResponse(200, homeView(items)) : never.promise)) as Route;
    }

    const names = ['Gym', 'Call', 'Pay'];
    const threeItems = () => names.map((name) => item(name.toLowerCase(), name));

    it('leaves none ticked when every one fails', async () => {
      const user = userEvent.setup();
      const saves = names.map(() => deferred());
      mockApi({
        [HOME]: homeOnce(threeItems()),
        [patchOf('gym')]: () => saves[0]!.promise,
        [patchOf('call')]: () => saves[1]!.promise,
        [patchOf('pay')]: () => saves[2]!.promise,
      });
      renderHome();
      for (const name of names) await user.click(within(await today()).getByRole('checkbox', { name }));
      await screen.findByRole('region', { name: 'Today, 3 of 3 done' });

      for (const save of saves) save.resolve(failed.clone());

      const tile = await screen.findByRole('region', { name: 'Today, 0 of 3 done' });
      for (const name of names) expect(within(tile).getByRole('checkbox', { name })).not.toBeChecked();
      expect(within(await greeting()).getByText('Three things left today.')).toBeInTheDocument();
    });

    it('keeps the two that saved when one fails', async () => {
      const user = userEvent.setup();
      const saves = names.map(() => deferred());
      mockApi({
        [HOME]: homeOnce(threeItems()),
        [patchOf('gym')]: () => saves[0]!.promise,
        [patchOf('call')]: () => saves[1]!.promise,
        [patchOf('pay')]: () => saves[2]!.promise,
      });
      renderHome();
      for (const name of names) await user.click(within(await today()).getByRole('checkbox', { name }));
      await screen.findByRole('region', { name: 'Today, 3 of 3 done' });

      saves[0]!.resolve(failed.clone());
      saves[1]!.resolve(jsonResponse(200, item('call', 'Call', true)));
      saves[2]!.resolve(jsonResponse(200, item('pay', 'Pay', true)));

      const tile = await screen.findByRole('region', { name: 'Today, 2 of 3 done' });
      expect(within(tile).getByRole('checkbox', { name: 'Gym' })).not.toBeChecked();
      expect(within(tile).getByRole('checkbox', { name: 'Call' })).toBeChecked();
      expect(within(tile).getByRole('checkbox', { name: 'Pay' })).toBeChecked();
      expect(within(await greeting()).getByText('One thing left today.')).toBeInTheDocument();
    });

    it('reloads Home once, when the last save is over', async () => {
      const user = userEvent.setup();
      const saves = [deferred(), deferred()];
      const server = homeServer(threeItems());
      const fetchMock = mockApi({
        [HOME]: server.route,
        [patchOf('gym')]: () => saves[0]!.promise,
        [patchOf('call')]: () => saves[1]!.promise,
      });
      renderHome();
      await user.click(within(await today()).getByRole('checkbox', { name: 'Gym' }));
      await user.click(within(await today()).getByRole('checkbox', { name: 'Call' }));

      server.tick('gym', true);
      saves[0]!.resolve(jsonResponse(200, item('gym', 'Gym', true)));
      await waitFor(() => expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(2));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(requestsTo(fetchMock, HOME)).toHaveLength(1);

      server.tick('call', true);
      saves[1]!.resolve(jsonResponse(200, item('call', 'Call', true)));
      await waitFor(() => expect(requestsTo(fetchMock, HOME)).toHaveLength(2));
    });

    it('reloads Home once when two failing saves end together', async () => {
      const user = userEvent.setup();
      const saves = [deferred(), deferred()];
      const fetchMock = mockApi({
        [HOME]: () => jsonResponse(200, homeView(threeItems())),
        [patchOf('gym')]: () => saves[0]!.promise,
        [patchOf('call')]: () => saves[1]!.promise,
      });
      renderHome();
      await user.click(within(await today()).getByRole('checkbox', { name: 'Gym' }));
      await user.click(within(await today()).getByRole('checkbox', { name: 'Call' }));

      saves[0]!.resolve(failed.clone());
      saves[1]!.resolve(failed.clone());

      await waitFor(() => expect(requestsTo(fetchMock, HOME)).toHaveLength(2));
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(requestsTo(fetchMock, HOME)).toHaveLength(2);
    });

    it('reloads Home once when two saves end together', async () => {
      const user = userEvent.setup();
      const saves = [deferred(), deferred()];
      const server = homeServer(threeItems());
      const fetchMock = mockApi({
        [HOME]: server.route,
        [patchOf('gym')]: () => saves[0]!.promise,
        [patchOf('call')]: () => saves[1]!.promise,
      });
      renderHome();
      await user.click(within(await today()).getByRole('checkbox', { name: 'Gym' }));
      await user.click(within(await today()).getByRole('checkbox', { name: 'Call' }));
      // The ticks go one after another: the second is sent once the first is answered.
      await waitFor(() => expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(1));

      server.tick('gym', true);
      server.tick('call', true);
      saves[0]!.resolve(jsonResponse(204));
      await waitFor(() => expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(2));
      saves[1]!.resolve(jsonResponse(204));

      await waitFor(() => expect(requestsTo(fetchMock, HOME)).toHaveLength(2));
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(requestsTo(fetchMock, HOME)).toHaveLength(2);
    });

    it('says so while another tick is still saving', async () => {
      const user = userEvent.setup();
      const saves = [deferred(), deferred()];
      mockApi({
        [HOME]: homeOnce(threeItems()),
        [patchOf('gym')]: () => saves[0]!.promise,
        [patchOf('call')]: () => saves[1]!.promise,
      });
      renderHome();
      await user.click(within(await today()).getByRole('checkbox', { name: 'Gym' }));
      await user.click(within(await today()).getByRole('checkbox', { name: 'Call' }));

      saves[0]!.resolve(failed.clone());

      expect(await screen.findByRole('status')).toHaveTextContent('Couldn’t update the to-do. Try again.');
    });

    it('says so when a tick fails after Home has been left', async () => {
      const user = userEvent.setup();
      const save = deferred();
      mockApi({ [HOME]: homeOnce(threeItems()), [patchOf('gym')]: () => save.promise });
      renderHome({ leavable: true });
      await user.click(within(await today()).getByRole('checkbox', { name: 'Gym' }));

      await user.click(screen.getByRole('button', { name: 'Leave Home' }));
      expect(screen.queryByRole('region', { name: /^Today/ })).not.toBeInTheDocument();
      save.resolve(failed.clone());

      expect(await screen.findByRole('status')).toHaveTextContent('Couldn’t update the to-do. Try again.');
    });
  });

  it('ticks for the tile’s date, not the phone’s, after midnight', async () => {
    const user = userEvent.setup();
    // The tile was loaded on Dec 10; the phone's clock has since moved on to Dec 11.
    vi.setSystemTime(new Date('2026-12-11T05:00:00Z'));
    const server = homeServer([item('gym', 'Gym')], { date: '2026-12-10' });
    const fetchMock = mockApi({ [HOME]: server.route, [patchOf('gym')]: jsonResponse(200, item('gym', 'Gym', true)) });
    const client = renderHome();
    const invalidate = vi.spyOn(client, 'invalidateQueries');

    await user.click(within(await today()).getByRole('checkbox', { name: 'Gym' }));

    await waitFor(() => expect(requestsTo(fetchMock, patchOf('gym'))).toEqual([{ done: true, on: '2026-12-10' }]));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['day', '2026-12-10'] }));
  });

  it('shows the start of today’s note, and … when there is more', async () => {
    mockApi({ [HOME]: jsonResponse(200, homeView([], { note: { excerpt: 'Çay, şəkər\nbread', more: true } })) });
    renderHome();

    const tile = await note();
    expect(tile).toHaveClass('bg-white');
    expect(within(tile).getByRole('link', { name: 'Today’s note' })).toHaveAttribute('href', '/checklist');
    const text = within(tile).getByText(/Çay, şəkər/);
    expect(text).toHaveClass('whitespace-pre-line');
    expect(text.textContent).toBe('Çay, şəkər\nbread…');
  });

  it('shows a whole note with no …', async () => {
    mockApi({ [HOME]: jsonResponse(200, homeView([], { note: { excerpt: 'Call Elvin', more: false } })) });
    renderHome();

    expect((await within(await note()).findByText('Call Elvin')).textContent).toBe('Call Elvin');
  });

  it('adds no second … to a line the server already cut', async () => {
    mockApi({ [HOME]: jsonResponse(200, homeView([], { note: { excerpt: 'A long line…', more: true } })) });
    renderHome();

    expect((await within(await note()).findByText(/A long line/)).textContent).toBe('A long line…');
  });

  it('says how to write a note when there is none', async () => {
    mockApi({ [HOME]: jsonResponse(200, homeView([])) });
    renderHome();

    expect(within(await note()).getByText('No note yet. Write one on the Checklist page.')).toBeInTheDocument();
  });
});
