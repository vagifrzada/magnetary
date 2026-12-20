import type { DayItemView, DayView } from '@magnetary/shared';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MotionConfig } from 'motion/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/Toast';
import { CurrencyProvider } from '../../lib/currency';
import { createQueryClient } from '../../lib/queryClient';
import { deferred, jsonResponse, mockApi, requestsTo, type Route } from '../../test-utils';
import { ChecklistPage } from './ChecklistPage';
import { dayItem } from './checklistFixtures';

// The day's to-dos and note on today's Checklist: ticking, deleting, adding and saving the note. "Now" is Tuesday
// 2026-12-08, 13:00 in Baku.

const NOW = new Date('2026-12-08T09:00:00Z');
const TODAY = '2026-12-08';

const DAY: DayView = {
  date: TODAY,
  items: [
    dayItem('item-domain', 'Renew domain', { carriedFrom: '2026-12-07' }),
    dayItem('item-call', 'Call supplier', { done: true }),
    dayItem('item-gym', 'Gym'),
  ],
  note: 'Ask about the parcel',
};

const URLS = {
  day: `GET /api/checklist/days/${TODAY}`,
  addItem: `POST /api/checklist/days/${TODAY}/items`,
  note: `PUT /api/checklist/days/${TODAY}/note`,
} as const;

function todayRoutes(overrides: Record<string, Route> = {}): Record<string, Route> {
  return { [URLS.day]: jsonResponse(200, DAY), ...overrides };
}

/** A day route that keeps what the item routes change, as the server would, so reloads show it. */
function dayServer(initial: DayView = DAY) {
  let day = initial;
  return {
    route: (() => jsonResponse(200, day)) as Route,
    tick(id: string, done: boolean) {
      day = { ...day, items: day.items.map((item) => (item.id === id ? { ...item, done } : item)) };
    },
    add(item: DayItemView) {
      day = { ...day, items: [...day.items, item] };
    },
    remove(id: string) {
      day = { ...day, items: day.items.filter((item) => item.id !== id) };
    },
  };
}

/** The Checklist page on today, with the providers the app shell gives it. */
function renderToday({ retry = false, client = createQueryClient() }: { retry?: boolean; client?: QueryClient } = {}) {
  // Retries would only slow the error tests down, so they are off unless a test is about them.
  if (!retry) {
    client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retry: false } });
  }
  const view = render(
    <QueryClientProvider client={client}>
      <CurrencyProvider>
        <MotionConfig reducedMotion="user">
          <ToastProvider>
            <MemoryRouter initialEntries={['/checklist']}>
              <ChecklistPage />
            </MemoryRouter>
          </ToastProvider>
        </MotionConfig>
      </CurrencyProvider>
    </QueryClientProvider>,
  );
  return { ...view, client };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function findToday() {
  return screen.findByRole('region', { name: 'To-dos' });
}

describe('a to-do with sub-items', () => {
  const NEWS = dayItem('item-news', 'Stay up to date', {
    templateItemId: 'tpl-news',
    subItems: [
      { text: 'Emails', done: false },
      { text: 'Slack', done: true },
    ],
  });
  const WITH_SUBS: DayView = { date: TODAY, items: [NEWS], note: '' };

  it('lists its sub-items under it, each one a checkbox, with how many are done', async () => {
    mockApi(todayRoutes({ [URLS.day]: jsonResponse(200, WITH_SUBS) }));
    renderToday();

    const parent = await screen.findByRole('checkbox', { name: 'Stay up to date' });
    expect(parent).toHaveAttribute('aria-checked', 'false');
    expect(parent).toHaveAccessibleDescription('1/2');
    const subs = screen.getByRole('list', { name: 'Stay up to date: sub-items' });
    expect(within(subs).getByRole('checkbox', { name: 'Emails' })).toHaveAttribute('aria-checked', 'false');
    expect(within(subs).getByRole('checkbox', { name: 'Slack' })).toHaveAttribute('aria-checked', 'true');
  });

  it('ticks one sub-item, and ticks the to-do at once when it was the last one open', async () => {
    const user = userEvent.setup();
    const patched = deferred();
    const fetchMock = mockApi(
      todayRoutes({
        [URLS.day]: jsonResponse(200, WITH_SUBS),
        'PATCH /api/checklist/day-items/item-news': () => patched.promise,
      }),
    );
    renderToday();

    await user.click(await screen.findByRole('checkbox', { name: 'Emails' }));

    expect(requestsTo(fetchMock, 'PATCH /api/checklist/day-items/item-news')).toEqual([
      { done: true, on: TODAY, sub: 0 },
    ]);
    expect(screen.getByRole('checkbox', { name: 'Emails' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('checkbox', { name: 'Stay up to date' })).toHaveAttribute('aria-checked', 'true');
    await act(async () => patched.resolve(jsonResponse(200, { ...NEWS, done: true })));
  });

  it('lists a sub-item’s own sub-items under it, and ticks one by its path', async () => {
    const user = userEvent.setup();
    const patched = deferred();
    const WORK = dayItem('item-work', 'Work', {
      subItems: [
        {
          text: 'Cihazone',
          done: false,
          subItems: [
            { text: 'Orders', done: true },
            { text: 'Stock', done: false },
          ],
        },
        { text: 'Magnetary', done: true },
      ],
    });
    const fetchMock = mockApi(
      todayRoutes({
        [URLS.day]: jsonResponse(200, { date: TODAY, items: [WORK], note: '' }),
        'PATCH /api/checklist/day-items/item-work': () => patched.promise,
      }),
    );
    renderToday();

    const nested = await screen.findByRole('list', { name: 'Cihazone: sub-items' });
    expect(screen.getByRole('checkbox', { name: 'Cihazone' })).toHaveAccessibleDescription('1/2');
    await user.click(within(nested).getByRole('checkbox', { name: 'Stock' }));

    expect(requestsTo(fetchMock, 'PATCH /api/checklist/day-items/item-work')).toEqual([
      { done: true, on: TODAY, sub: [0, 1] },
    ]);
    // The last open one ticks its parent, and that ticks the to-do.
    expect(screen.getByRole('checkbox', { name: 'Cihazone' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('checkbox', { name: 'Work' })).toHaveAttribute('aria-checked', 'true');
    await act(async () => patched.resolve(jsonResponse(200, { ...WORK, done: true })));
  });

  it('ticks the to-do and every sub-item with one click on the to-do', async () => {
    const user = userEvent.setup();
    const patched = deferred();
    const fetchMock = mockApi(
      todayRoutes({
        [URLS.day]: jsonResponse(200, WITH_SUBS),
        'PATCH /api/checklist/day-items/item-news': () => patched.promise,
      }),
    );
    renderToday();

    await user.click(await screen.findByRole('checkbox', { name: 'Stay up to date' }));

    expect(requestsTo(fetchMock, 'PATCH /api/checklist/day-items/item-news')).toEqual([{ done: true, on: TODAY }]);
    for (const name of ['Stay up to date', 'Emails', 'Slack']) {
      expect(screen.getByRole('checkbox', { name })).toHaveAttribute('aria-checked', 'true');
    }
    await act(async () => patched.resolve(jsonResponse(200, { ...NEWS, done: true })));
  });
});

describe('reordering a to-do’s sub-items', () => {
  const WORK = dayItem('item-work', 'Work', {
    subItems: [
      {
        text: 'Cihazone',
        done: false,
        subItems: [
          { text: 'Orders', done: true },
          { text: 'Stock', done: false },
        ],
      },
      { text: 'Onetarz', done: true },
      { text: 'Magnetary', done: false },
    ],
  });
  const WORK_DAY: DayView = { date: TODAY, items: [WORK], note: '' };
  const PATCH_WORK = 'PATCH /api/checklist/day-items/item-work';
  // Each box's label, without the done count beside it.
  const texts = (name: string) =>
    within(screen.getByRole('list', { name }))
      .getAllByRole('checkbox')
      .map((box) => document.getElementById(box.getAttribute('aria-labelledby')!)!.textContent);

  it('moves a sub-item with its own sub-items, keeping every tick, and saves the whole list', async () => {
    const user = userEvent.setup();
    const saved = deferred();
    const fetchMock = mockApi(
      todayRoutes({ [URLS.day]: jsonResponse(200, WORK_DAY), [PATCH_WORK]: () => saved.promise }),
    );
    renderToday();

    const cihazone = await screen.findByRole('group', { name: 'Cihazone' });
    await user.click(within(cihazone).getByRole('button', { name: 'Move down' }));

    expect(requestsTo(fetchMock, PATCH_WORK)).toEqual([
      {
        subItems: [
          { text: 'Onetarz' },
          { text: 'Cihazone', subItems: [{ text: 'Orders' }, { text: 'Stock' }] },
          { text: 'Magnetary' },
        ],
        on: TODAY,
      },
    ]);
    expect(texts('Work: sub-items')).toEqual(['Onetarz', 'Cihazone', 'Orders', 'Stock', 'Magnetary']);
    expect(screen.getByRole('checkbox', { name: 'Onetarz' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('checkbox', { name: 'Orders' })).toHaveAttribute('aria-checked', 'true');
    await act(async () => saved.resolve(jsonResponse(200, WORK)));
  });

  it('moves a nested sub-item among its own siblings only', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(
      todayRoutes({ [URLS.day]: jsonResponse(200, WORK_DAY), [PATCH_WORK]: jsonResponse(200, WORK) }),
    );
    renderToday();

    const stock = await screen.findByRole('group', { name: 'Stock' });
    expect(within(stock).getByRole('button', { name: 'Move down' })).toBeDisabled();
    await user.click(within(stock).getByRole('button', { name: 'Move up' }));

    expect(requestsTo(fetchMock, PATCH_WORK)).toEqual([
      {
        subItems: [
          { text: 'Cihazone', subItems: [{ text: 'Stock' }, { text: 'Orders' }] },
          { text: 'Onetarz' },
          { text: 'Magnetary' },
        ],
        on: TODAY,
      },
    ]);
  });

  it('puts the order back and says so when the save fails', async () => {
    const user = userEvent.setup();
    mockApi(
      todayRoutes({
        [URLS.day]: jsonResponse(200, WORK_DAY),
        [PATCH_WORK]: jsonResponse(500, { error: 'internal' }),
      }),
    );
    renderToday();

    const magnetary = await screen.findByRole('group', { name: 'Magnetary' });
    await user.click(within(magnetary).getByRole('button', { name: 'Move up' }));

    expect(await screen.findByText('Couldn’t save the order. Try again.')).toBeInTheDocument();
    await waitFor(() =>
      expect(texts('Work: sub-items')).toEqual(['Cihazone', 'Orders', 'Stock', 'Onetarz', 'Magnetary']),
    );
  });
});

describe('editing a to-do of the day', () => {
  it('changes this day’s copy, its text and sub-items, from the pencil', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(
      todayRoutes({
        'PATCH /api/checklist/day-items/item-gym': jsonResponse(200, dayItem('item-gym', 'Gym: legs')),
      }),
    );
    renderToday();

    await user.click(await screen.findByRole('button', { name: 'Edit Gym' }));
    const sheet = await screen.findByRole('dialog', { name: 'Edit to-do' });
    const field = within(sheet).getByRole('textbox', { name: 'To-do' });
    await user.clear(field);
    await user.type(field, 'Gym: legs');
    await user.type(within(sheet).getByRole('textbox', { name: 'New sub-item' }), 'Squats{Enter}Lunges');
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('To-do saved')).toBeInTheDocument();
    expect(requestsTo(fetchMock, 'PATCH /api/checklist/day-items/item-gym')).toEqual([
      { text: 'Gym: legs', subItems: [{ text: 'Squats' }, { text: 'Lunges' }], on: TODAY },
    ]);
  });

  it('reorders sub-items in the sheet, a sub-item’s own going along, by Move buttons and Alt+arrows', async () => {
    const user = userEvent.setup();
    const WORK = dayItem('item-work', 'Work', {
      subItems: [
        { text: 'Cihazone', done: false, subItems: [{ text: 'Orders', done: false }] },
        { text: 'Onetarz', done: false },
        { text: 'Magnetary', done: false },
      ],
    });
    const fetchMock = mockApi(
      todayRoutes({
        [URLS.day]: jsonResponse(200, { date: TODAY, items: [WORK], note: '' }),
        'PATCH /api/checklist/day-items/item-work': jsonResponse(200, WORK),
      }),
    );
    renderToday();

    await user.click(await screen.findByRole('button', { name: 'Edit Work' }));
    const sheet = await screen.findByRole('dialog', { name: 'Edit to-do' });
    await user.click(
      within(within(sheet).getByRole('group', { name: 'Cihazone' })).getByRole('button', { name: 'Move down' }),
    );
    // The moved row keeps the keyboard on its Move buttons.
    expect(
      within(within(sheet).getByRole('group', { name: 'Cihazone' })).getByRole('button', { name: 'Move down' }),
    ).toHaveFocus();
    expect(within(sheet).getByRole('textbox', { name: 'Sub-item 1 of sub-item 2' })).toHaveValue('Orders');
    await user.click(within(sheet).getByRole('textbox', { name: 'Sub-item 3' }));
    await user.keyboard('{Alt>}{ArrowUp}{/Alt}');
    expect(within(sheet).getByRole('textbox', { name: 'Sub-item 2' })).toHaveValue('Magnetary');
    expect(within(sheet).getByRole('textbox', { name: 'Sub-item 2' })).toHaveFocus();
    // The empty box that adds the next sub-item stays last and has no Move buttons.
    expect(
      within(sheet)
        .getAllByRole('group')
        .map((group) => group.getAttribute('aria-label')),
    ).toEqual(['Onetarz', 'Magnetary', 'Cihazone', 'Orders']);
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('To-do saved')).toBeInTheDocument();
    expect(requestsTo(fetchMock, 'PATCH /api/checklist/day-items/item-work')).toEqual([
      {
        subItems: [{ text: 'Onetarz' }, { text: 'Magnetary' }, { text: 'Cihazone', subItems: [{ text: 'Orders' }] }],
        on: TODAY,
      },
    ]);
  });

  it('nests a sub-item under the one above it with Tab, or with its indent button', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(
      todayRoutes({
        'PATCH /api/checklist/day-items/item-gym': jsonResponse(200, dayItem('item-gym', 'Gym')),
      }),
    );
    renderToday();

    await user.click(await screen.findByRole('button', { name: 'Edit Gym' }));
    const sheet = await screen.findByRole('dialog', { name: 'Edit to-do' });
    await user.type(
      within(sheet).getByRole('textbox', { name: 'New sub-item' }),
      'Legs{Enter}{Tab}Squats{Enter}Lunges',
    );
    expect(within(sheet).getByRole('textbox', { name: 'Sub-item 2 of sub-item 1' })).toHaveValue('Lunges');
    // Only two levels of sub-items: a nested one can't go further in.
    expect(within(sheet).queryByRole('button', { name: 'Indent Lunges' })).not.toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: 'Outdent Lunges' }));
    await user.click(within(sheet).getByRole('button', { name: 'Indent Lunges' }));
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('To-do saved')).toBeInTheDocument();
    expect(requestsTo(fetchMock, 'PATCH /api/checklist/day-items/item-gym')).toEqual([
      { subItems: [{ text: 'Legs', subItems: [{ text: 'Squats' }, { text: 'Lunges' }] }], on: TODAY },
    ]);
  });
});

describe('the to-dos of the day', () => {
  it('archives the day’s checklist at once, then restores it from the Archived fold', async () => {
    const user = userEvent.setup();
    const ARCHIVE = `POST /api/checklist/days/${TODAY}/archive`;
    const RESTORE = `POST /api/checklist/days/${TODAY}/restore`;
    const archivedDay: DayView = { ...DAY, items: [], archived: DAY.items };
    let archived = false;
    const fetchMock = mockApi(
      todayRoutes({
        [URLS.day]: () => jsonResponse(200, archived ? archivedDay : DAY),
        [ARCHIVE]: () => {
          archived = true;
          return jsonResponse(200, archivedDay);
        },
        [RESTORE]: () => {
          archived = false;
          return jsonResponse(200, DAY);
        },
      }),
    );
    renderToday();

    await user.click(await screen.findByRole('button', { name: 'Archive this day’s checklist' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(await screen.findByText('Checklist archived')).toBeInTheDocument();
    expect(requestsTo(fetchMock, ARCHIVE)).toHaveLength(1);
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Gym' })).not.toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Archived checklist (3)' }));
    expect(screen.getByText('Gym')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Restore' }));

    expect(await screen.findByText('Checklist restored')).toBeInTheDocument();
    expect(requestsTo(fetchMock, RESTORE)).toHaveLength(1);
    expect(await screen.findByRole('checkbox', { name: 'Gym' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Archived checklist/ })).not.toBeInTheDocument();
  });

  it('deletes the archived checklist only once the confirmation box says so', async () => {
    const user = userEvent.setup();
    const DELETE = `DELETE /api/checklist/days/${TODAY}/archived`;
    let deleted = false;
    const fetchMock = mockApi(
      todayRoutes({
        [URLS.day]: () => jsonResponse(200, { ...DAY, items: [], archived: deleted ? [] : DAY.items }),
        [DELETE]: () => {
          deleted = true;
          return jsonResponse(204);
        },
      }),
    );
    renderToday();

    await user.click(await screen.findByRole('button', { name: 'Archived checklist (3)' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    const box = screen.getByRole('alertdialog', { name: 'Delete the archived checklist?' });
    expect(box).toHaveAccessibleDescription(/All 3 archived to-dos from Tue, Dec 8 will be deleted/);
    expect(within(box).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    expect(requestsTo(fetchMock, DELETE)).toHaveLength(0);
    await user.click(within(box).getByRole('button', { name: 'Delete' }));

    expect(await screen.findByText('Archived checklist deleted')).toBeInTheDocument();
    expect(requestsTo(fetchMock, DELETE)).toHaveLength(1);
    await waitFor(() => expect(screen.queryByRole('button', { name: /Archived checklist/ })).not.toBeInTheDocument());
  });

  it('lists today’s to-dos and tags a carried one with the day it came from', async () => {
    mockApi(todayRoutes());
    renderToday();

    const today = await findToday();
    const domain = await within(today).findByRole('checkbox', { name: 'Renew domain' });
    expect(domain).toHaveAttribute('aria-checked', 'false');
    expect(domain).toHaveAccessibleDescription('from Dec 7');
    expect(within(today).getByRole('checkbox', { name: 'Call supplier' })).toHaveAttribute('aria-checked', 'true');
    expect(within(today).getByRole('checkbox', { name: 'Gym' })).not.toHaveAccessibleDescription();
  });

  it('says how to start when the day has no to-dos', async () => {
    mockApi(todayRoutes({ [URLS.day]: jsonResponse(200, { date: TODAY, items: [], note: '' }) }));
    renderToday();

    const today = await findToday();
    expect(await within(today).findByText('No to-dos yet. Add the first one for today.')).toBeInTheDocument();
    expect(within(today).getByRole('textbox', { name: 'Add a to-do' })).toBeInTheDocument();
  });

  describe('ticking', () => {
    it('ticks a to-do for the viewed day, then reloads the day', async () => {
      const user = userEvent.setup();
      const day = dayServer();
      const fetchMock = mockApi(
        todayRoutes({
          [URLS.day]: day.route,
          'PATCH /api/checklist/day-items/item-gym': () => {
            day.tick('item-gym', true);
            // The answer for the item alone says nothing about the day, so the list reloads instead.
            return jsonResponse(200, {
              id: 'item-gym',
              text: 'Gym',
              done: true,
              carriedFrom: null,
            });
          },
        }),
      );
      renderToday();

      await user.click(await screen.findByRole('checkbox', { name: 'Gym' }));

      expect(requestsTo(fetchMock, 'PATCH /api/checklist/day-items/item-gym')).toEqual([{ done: true, on: TODAY }]);
      await waitFor(() => expect(requestsTo(fetchMock, URLS.day)).toHaveLength(2));
      expect(screen.getByRole('checkbox', { name: 'Gym' })).toHaveAttribute('aria-checked', 'true');
    });

    it('shows the tick before the server answers', async () => {
      const user = userEvent.setup();
      const day = dayServer();
      const patch = deferred();
      const fetchMock = mockApi(
        todayRoutes({
          [URLS.day]: day.route,
          'PATCH /api/checklist/day-items/item-gym': () => patch.promise,
        }),
      );
      renderToday();
      const gym = await screen.findByRole('checkbox', { name: 'Gym' });

      await user.click(gym);

      await waitFor(() => expect(gym).toHaveAttribute('aria-checked', 'true'));
      day.tick('item-gym', true);
      patch.resolve(jsonResponse(200, { id: 'item-gym', text: 'Gym', done: true, carriedFrom: null }));
      await waitFor(() => expect(requestsTo(fetchMock, URLS.day)).toHaveLength(2));
      expect(screen.getByRole('checkbox', { name: 'Gym' })).toHaveAttribute('aria-checked', 'true');
    });

    it('ticks a carried to-do on the viewed day, not the day it came from', async () => {
      const user = userEvent.setup();
      const day = dayServer();
      const fetchMock = mockApi(
        todayRoutes({
          [URLS.day]: day.route,
          'PATCH /api/checklist/day-items/item-domain': () => {
            day.tick('item-domain', true);
            return jsonResponse(200, {
              id: 'item-domain',
              text: 'Renew domain',
              done: true,
              carriedFrom: null,
            });
          },
        }),
      );
      renderToday();

      await user.click(await screen.findByRole('checkbox', { name: 'Renew domain' }));

      expect(requestsTo(fetchMock, 'PATCH /api/checklist/day-items/item-domain')).toEqual([{ done: true, on: TODAY }]);
      await waitFor(() => expect(requestsTo(fetchMock, URLS.day)).toHaveLength(2));
      const domain = screen.getByRole('checkbox', { name: 'Renew domain' });
      expect(domain).toHaveAttribute('aria-checked', 'true');
      expect(domain).toHaveAccessibleDescription('from Dec 7');
    });

    it('unticks a done to-do', async () => {
      const user = userEvent.setup();
      const day = dayServer();
      const fetchMock = mockApi(
        todayRoutes({
          [URLS.day]: day.route,
          'PATCH /api/checklist/day-items/item-call': () => {
            day.tick('item-call', false);
            return jsonResponse(200, {
              id: 'item-call',
              text: 'Call supplier',
              done: false,
              carriedFrom: null,
            });
          },
        }),
      );
      renderToday();

      await user.click(await screen.findByRole('checkbox', { name: 'Call supplier' }));

      expect(requestsTo(fetchMock, 'PATCH /api/checklist/day-items/item-call')).toEqual([{ done: false, on: TODAY }]);
      await waitFor(() => expect(requestsTo(fetchMock, URLS.day)).toHaveLength(2));
      expect(screen.getByRole('checkbox', { name: 'Call supplier' })).toHaveAttribute('aria-checked', 'false');
    });

    it('puts the tick back and says so when saving it fails', async () => {
      const user = userEvent.setup();
      mockApi(todayRoutes({ 'PATCH /api/checklist/day-items/item-gym': jsonResponse(500, { error: 'internal' }) }));
      renderToday();
      const gym = await screen.findByRole('checkbox', { name: 'Gym' });

      await user.click(gym);

      expect(await screen.findByText('Couldn’t update the to-do. Try again.')).toBeInTheDocument();
      await waitFor(() =>
        expect(screen.getByRole('checkbox', { name: 'Gym' })).toHaveAttribute('aria-checked', 'false'),
      );
    });
  });

  describe('deleting', () => {
    const DELETE_GYM = 'DELETE /api/checklist/day-items/item-gym';

    function deletingServer() {
      const day = dayServer();
      const fetchMock = mockApi(
        todayRoutes({
          [URLS.day]: day.route,
          [DELETE_GYM]: () => {
            day.remove('item-gym');
            return jsonResponse(204);
          },
          'DELETE /api/checklist/day-items/item-domain': () => {
            day.remove('item-domain');
            return jsonResponse(204);
          },
        }),
      );
      return fetchMock;
    }

    it('deletes the to-do on one tap and says so', async () => {
      const user = userEvent.setup();
      const fetchMock = deletingServer();
      renderToday();
      await user.click(await screen.findByRole('button', { name: 'Delete Gym' }));

      expect(await screen.findByText('To-do deleted')).toBeInTheDocument();
      expect(requestsTo(fetchMock, DELETE_GYM)).toHaveLength(1);
      await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Gym' })).not.toBeInTheDocument());
      expect(screen.getByRole('checkbox', { name: 'Call supplier' })).toBeInTheDocument();
    });

    it('deletes a to-do carried over from an earlier day', async () => {
      const user = userEvent.setup();
      const fetchMock = deletingServer();
      renderToday();

      await user.click(await screen.findByRole('button', { name: 'Delete Renew domain' }));

      expect(await screen.findByText('To-do deleted')).toBeInTheDocument();
      expect(requestsTo(fetchMock, 'DELETE /api/checklist/day-items/item-domain')).toHaveLength(1);
      await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Renew domain' })).not.toBeInTheDocument());
    });

    it('can be done from the keyboard', async () => {
      const user = userEvent.setup();
      const fetchMock = deletingServer();
      renderToday();
      await user.click(await screen.findByRole('checkbox', { name: 'Gym' }));
      await user.tab();
      expect(screen.getByRole('button', { name: 'Edit Gym' })).toHaveFocus();
      await user.tab();
      expect(screen.getByRole('button', { name: 'Delete Gym' })).toHaveFocus();

      await user.keyboard('{Enter}');

      expect(await screen.findByText('To-do deleted')).toBeInTheDocument();
      expect(requestsTo(fetchMock, DELETE_GYM)).toHaveLength(1);
    });

    it('keeps the to-do and says so when deleting fails', async () => {
      const user = userEvent.setup();
      mockApi(todayRoutes({ [DELETE_GYM]: jsonResponse(500, { error: 'internal' }) }));
      renderToday();

      await user.click(await screen.findByRole('button', { name: 'Delete Gym' }));

      expect(await screen.findByText('Couldn’t delete the to-do. Try again.')).toBeInTheDocument();
      expect(screen.getByRole('checkbox', { name: 'Gym' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Delete Gym' })).toBeEnabled();
    });

    it('moves focus to the Add field when the last to-do is deleted', async () => {
      const user = userEvent.setup();
      const day = dayServer({ ...DAY, items: [DAY.items[2]!] });
      mockApi(
        todayRoutes({
          [URLS.day]: day.route,
          [DELETE_GYM]: () => {
            day.remove('item-gym');
            return jsonResponse(204);
          },
        }),
      );
      renderToday();

      await user.click(await screen.findByRole('button', { name: 'Delete Gym' }));

      await screen.findByText('No to-dos yet. Add the first one for today.');
      expect(screen.getByRole('textbox', { name: 'Add a to-do' })).toHaveFocus();
    });

    it('leaves focus alone when it has moved elsewhere by the time the delete is done', async () => {
      const user = userEvent.setup();
      deletingServer();
      renderToday();
      await user.click(await screen.findByRole('button', { name: 'Delete Gym' }));
      await user.click(screen.getByRole('tab', { name: 'Write' }));
      const note = screen.getByRole('textbox', { name: 'Note' });

      await screen.findByText('To-do deleted');

      expect(note).toHaveFocus();
    });

    it('reloads every day, since a carried to-do shows on other days too', async () => {
      const user = userEvent.setup();
      deletingServer();
      const { client } = renderToday();
      const invalidate = vi.spyOn(client, 'invalidateQueries');

      await user.click(await screen.findByRole('button', { name: 'Delete Gym' }));

      await screen.findByText('To-do deleted');
      expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toContainEqual(['day']);
    });
  });

  describe('adding', () => {
    const MILK = dayItem('item-milk', 'Buy milk');

    it('adds a to-do on Enter and clears the input', async () => {
      const user = userEvent.setup();
      const day = dayServer();
      const fetchMock = mockApi(
        todayRoutes({
          [URLS.day]: day.route,
          [URLS.addItem]: () => {
            day.add(MILK);
            return jsonResponse(201, MILK);
          },
        }),
      );
      renderToday();
      const input = await screen.findByRole('textbox', { name: 'Add a to-do' });

      await user.type(input, '  Buy milk {Enter}');

      expect(await screen.findByRole('checkbox', { name: 'Buy milk' })).toBeInTheDocument();
      expect(requestsTo(fetchMock, URLS.addItem)).toEqual([{ id: expect.any(String), text: 'Buy milk' }]);
      expect(input).toHaveValue('');
      await waitFor(() => expect(requestsTo(fetchMock, URLS.day)).toHaveLength(2));
      expect(screen.getAllByRole('checkbox', { name: 'Buy milk' })).toHaveLength(1);
    });

    it('keeps the Add button off until there is text, and adds with it as well as with Enter', async () => {
      const user = userEvent.setup();
      const day = dayServer();
      const fetchMock = mockApi(
        todayRoutes({
          [URLS.day]: day.route,
          [URLS.addItem]: () => {
            day.add(MILK);
            return jsonResponse(201, MILK);
          },
        }),
      );
      renderToday();
      const input = await screen.findByRole('textbox', { name: 'Add a to-do' });
      const add = screen.getByRole('button', { name: 'Add' });
      expect(add).toBeDisabled();

      await user.type(input, '   ');
      expect(add).toBeDisabled();
      await user.clear(input);
      await user.type(input, 'Buy milk');
      expect(add).toBeEnabled();
      await user.click(add);

      expect(await screen.findByRole('checkbox', { name: 'Buy milk' })).toBeInTheDocument();
      expect(requestsTo(fetchMock, URLS.addItem)).toEqual([{ id: expect.any(String), text: 'Buy milk' }]);
      expect(input).toHaveValue('');
      expect(add).toBeDisabled();
    });

    it('does nothing for a to-do of only spaces', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(todayRoutes());
      renderToday();
      const input = await screen.findByRole('textbox', { name: 'Add a to-do' });

      await user.type(input, '   {Enter}');

      expect(requestsTo(fetchMock, URLS.addItem)).toHaveLength(0);
      expect(input).toHaveValue('   ');
    });

    it('adds once when Enter is pressed again while the first add is on its way', async () => {
      const user = userEvent.setup();
      const day = dayServer();
      const add = deferred();
      const fetchMock = mockApi(todayRoutes({ [URLS.day]: day.route, [URLS.addItem]: () => add.promise }));
      renderToday();
      const input = await screen.findByRole('textbox', { name: 'Add a to-do' });

      await user.type(input, 'Buy milk{Enter}');
      await user.keyboard('{Enter}');

      expect(requestsTo(fetchMock, URLS.addItem)).toHaveLength(1);
      day.add(MILK);
      add.resolve(jsonResponse(201, MILK));
      expect(await screen.findByRole('checkbox', { name: 'Buy milk' })).toBeInTheDocument();
      await waitFor(() => expect(requestsTo(fetchMock, URLS.day)).toHaveLength(2));
      expect(requestsTo(fetchMock, URLS.addItem)).toHaveLength(1);
      expect(input).toHaveValue('');
    });

    it('keeps the text and says so when adding fails', async () => {
      const user = userEvent.setup();
      mockApi(todayRoutes({ [URLS.addItem]: jsonResponse(500, { error: 'internal' }) }));
      renderToday();
      const input = await screen.findByRole('textbox', { name: 'Add a to-do' });

      await user.type(input, 'Buy milk{Enter}');

      expect(await screen.findByText('Couldn’t add the to-do. Try again.')).toBeInTheDocument();
      expect(input).toHaveValue('Buy milk');
      expect(screen.getByRole('button', { name: 'Add' })).toBeEnabled();
      expect(screen.queryByRole('checkbox', { name: 'Buy milk' })).not.toBeInTheDocument();
    });
  });

  describe('the note', () => {
    function useFakeClock() {
      vi.useRealTimers();
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: NOW });
    }

    it('shows a note saved on leaving the page when it is opened again, before the day has reloaded', async () => {
      const user = userEvent.setup();
      let note = DAY.note;
      const reopened = deferred();
      let reads = 0;
      mockApi(
        todayRoutes({
          [URLS.day]: () => (++reads === 1 ? jsonResponse(200, { ...DAY, note }) : reopened.promise),
          [URLS.note]: () => {
            note = 'Ask about the parcel, call Murad';
            return jsonResponse(200, { updatedAt: null });
          },
        }),
      );
      const client = createQueryClient();
      const first = renderToday({ client });
      await user.click(await screen.findByRole('tab', { name: 'Write' }));
      await user.type(screen.getByRole('textbox', { name: 'Note' }), ', call Murad');

      // Leaving the page saves the note that is still waiting, and the day is cached without it.
      first.unmount();
      await waitFor(() => expect(note).toBe('Ask about the parcel, call Murad'));
      renderToday({ client });

      expect(await screen.findByText('Ask about the parcel, call Murad')).toBeInTheDocument();
      reopened.resolve(jsonResponse(200, { ...DAY, note }));
    });

    it('keeps the typed text and says so when saving fails', async () => {
      mockApi(todayRoutes({ [URLS.note]: jsonResponse(500, { error: 'internal' }) }));
      renderToday();
      fireEvent.click(await screen.findByRole('tab', { name: 'Write' }));
      const note = screen.getByRole('textbox', { name: 'Note' });
      useFakeClock();

      fireEvent.change(note, { target: { value: 'Call Murad' } });
      await vi.advanceTimersByTimeAsync(600);

      await vi.waitFor(() => expect(screen.getByText('Couldn’t save the note. Try again.')).toBeInTheDocument());
      expect(note).toHaveValue('Call Murad');
    });
  });
});
