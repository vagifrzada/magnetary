import type { DayItemView, DayView } from '@board/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MotionConfig } from 'motion/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/Toast';
import { CurrencyProvider } from '../../lib/currency';
import { createQueryClient } from '../../lib/queryClient';
import { deferred, jsonResponse, mockApi, type Route } from '../../test-utils';
import { ChecklistPage } from './ChecklistPage';
import { dayItem } from './checklistFixtures';
import { MORNING } from './templates/templateFixtures';

// "Now" is Tuesday 2026-12-08, 13:00 in Baku.
const NOW = new Date('2026-12-08T09:00:00Z');
const TODAY = '2026-12-08';

const CARRIED = dayItem('i-carried', 'Renew domain', { carriedFrom: '2026-12-05' });
const CALL = dayItem('i-call', 'Call supplier');
const GYM = dayItem('i-gym', 'Gym');
const PACK = dayItem('i-pack', 'Pack parcels');

function day(date: string, items: DayItemView[] = [], note = ''): DayView {
  return { date, items, note };
}

const dayUrl = (date: string) => `GET /api/checklist/days/${date}`;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function Where() {
  const { pathname, search } = useLocation();
  return <output data-testid="location">{pathname + search}</output>;
}

function renderChecklist(entry = '/checklist') {
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retry: false } });
  return render(
    <QueryClientProvider client={client}>
      <CurrencyProvider>
        <MotionConfig reducedMotion="user">
          <ToastProvider>
            <MemoryRouter initialEntries={[entry]}>
              <ChecklistPage />
              <Where />
            </MemoryRouter>
          </ToastProvider>
        </MotionConfig>
      </CurrencyProvider>
    </QueryClientProvider>,
  );
}

const location = () => screen.getByTestId('location').textContent;

/** A day route that keeps what the item routes change, as the server would. */
function dayServer(initial: DayView) {
  let current = initial;
  return {
    route: (() => jsonResponse(200, current)) as Route,
    set(items: DayItemView[]) {
      current = { ...current, items };
    },
  };
}

function calls(fetchMock: ReturnType<typeof mockApi>, key: string) {
  return fetchMock.mock.calls
    .filter(([input, init]) => `${init?.method ?? 'GET'} ${String(input)}` === key)
    .map(([, init]) => (init?.body ? JSON.parse(String(init.body)) : undefined));
}

async function findDay() {
  return screen.findByRole('region', { name: 'To-dos' });
}

describe('ChecklistPage: which day', () => {
  it('is the Checklist page', async () => {
    mockApi({ [dayUrl(TODAY)]: jsonResponse(200, day(TODAY)) });
    renderChecklist();

    expect(screen.getByRole('heading', { level: 1, name: 'Checklist' })).not.toHaveClass('sr-only');
    await findDay();
  });

  it('shows today when the address has no date', async () => {
    mockApi({ [dayUrl(TODAY)]: jsonResponse(200, day(TODAY, [CALL])) });
    renderChecklist();

    expect(await screen.findByRole('heading', { name: /Tue, Dec 8/ })).toHaveTextContent('Today');
    expect(await screen.findByRole('checkbox', { name: 'Call supplier' })).toBeInTheDocument();
  });

  it('shows the day in the address, with a word for yesterday', async () => {
    mockApi({ [dayUrl('2026-12-07')]: jsonResponse(200, day('2026-12-07', [CALL])) });
    renderChecklist('/checklist?date=2026-12-07');

    const heading = await screen.findByRole('heading', { name: /Mon, Dec 7/ });
    expect(heading).toHaveTextContent('Yesterday');
    expect(await screen.findByRole('checkbox', { name: 'Call supplier' })).toBeInTheDocument();
  });

  it('says Tomorrow for tomorrow and nothing for other days', async () => {
    mockApi({
      [dayUrl('2026-12-09')]: jsonResponse(200, day('2026-12-09')),
      [dayUrl('2026-12-01')]: jsonResponse(200, day('2026-12-01')),
    });
    const first = renderChecklist('/checklist?date=2026-12-09');
    expect(await screen.findByRole('heading', { name: /Wed, Dec 9/ })).toHaveTextContent('Tomorrow');
    first.unmount();

    renderChecklist('/checklist?date=2026-12-01');
    const heading = await screen.findByRole('heading', { name: /Tue, Dec 1/ });
    expect(heading).not.toHaveTextContent(/Today|Yesterday|Tomorrow/);
  });

  it.each(['abc', '2026-02-30', '2026-13-01', '2026-1-5', ''])('falls back to today for the date %j', async (bad) => {
    mockApi({ [dayUrl(TODAY)]: jsonResponse(200, day(TODAY, [CALL])) });
    renderChecklist(`/checklist?date=${bad}`);

    expect(await screen.findByRole('heading', { name: /Tue, Dec 8/ })).toBeInTheDocument();
    expect(await screen.findByRole('checkbox', { name: 'Call supplier' })).toBeInTheDocument();
  });

  it('goes to the previous and the next day with the buttons', async () => {
    const user = userEvent.setup();
    mockApi({
      [dayUrl(TODAY)]: jsonResponse(200, day(TODAY)),
      [dayUrl('2026-12-07')]: jsonResponse(200, day('2026-12-07')),
      [dayUrl('2026-12-06')]: jsonResponse(200, day('2026-12-06')),
    });
    renderChecklist();
    await screen.findByRole('heading', { name: /Tue, Dec 8/ });

    await user.click(screen.getByRole('button', { name: 'Previous day' }));
    expect(await screen.findByRole('heading', { name: /Mon, Dec 7/ })).toBeInTheDocument();
    expect(location()).toBe('/checklist?date=2026-12-07');

    await user.click(screen.getByRole('button', { name: 'Previous day' }));
    expect(await screen.findByRole('heading', { name: /Sun, Dec 6/ })).toBeInTheDocument();
    expect(location()).toBe('/checklist?date=2026-12-06');

    await user.click(screen.getByRole('button', { name: 'Next day' }));
    await user.click(screen.getByRole('button', { name: 'Next day' }));
    expect(await screen.findByRole('heading', { name: /Tue, Dec 8/ })).toBeInTheDocument();
    expect(location()).toBe('/checklist');
  });

  it('moves across a month and a year end', async () => {
    const user = userEvent.setup();
    mockApi({
      [dayUrl('2027-01-01')]: jsonResponse(200, day('2027-01-01')),
      [dayUrl('2026-12-31')]: jsonResponse(200, day('2026-12-31')),
    });
    renderChecklist('/checklist?date=2027-01-01');
    await screen.findByRole('heading', { name: /Fri, Jan 1/ });

    await user.click(screen.getByRole('button', { name: 'Previous day' }));

    expect(await screen.findByRole('heading', { name: /Thu, Dec 31/ })).toBeInTheDocument();
  });

  it('jumps to a date picked in the date field', async () => {
    mockApi({
      [dayUrl(TODAY)]: jsonResponse(200, day(TODAY)),
      [dayUrl('2026-11-20')]: jsonResponse(200, day('2026-11-20', [CALL])),
    });
    renderChecklist();
    const field = await screen.findByLabelText('Go to date');
    expect(field).toHaveValue(TODAY);

    fireEvent.change(field, { target: { value: '2026-11-20' } });

    expect(await screen.findByRole('heading', { name: /Fri, Nov 20/ })).toBeInTheDocument();
    expect(location()).toBe('/checklist?date=2026-11-20');
    expect(screen.getByLabelText('Go to date')).toHaveValue('2026-11-20');
  });

  it('ignores the early years a date field passes through while a year is typed', async () => {
    const fetchMock = mockApi({ [dayUrl(TODAY)]: jsonResponse(200, day(TODAY)) });
    renderChecklist();
    const field = await screen.findByLabelText('Go to date');
    await screen.findByText('No to-dos yet. Add the first one for today.');

    for (const value of ['0002-12-08', '0020-12-08', '0202-12-08', '1999-12-31']) {
      fireEvent.change(field, { target: { value } });
    }

    expect(location()).toBe('/checklist');
    expect(screen.getByRole('heading', { name: /Tue, Dec 8/ })).toBeInTheDocument();
    expect(fetchMock.mock.calls.map(([input]) => String(input))).toEqual(['/api/checklist/days/2026-12-08']);
  });

  it('ignores a cleared date field', async () => {
    mockApi({ [dayUrl(TODAY)]: jsonResponse(200, day(TODAY)) });
    renderChecklist();
    const field = await screen.findByLabelText('Go to date');

    fireEvent.change(field, { target: { value: '' } });

    expect(screen.getByRole('heading', { name: /Tue, Dec 8/ })).toBeInTheDocument();
    expect(location()).toBe('/checklist');
  });
});

describe('ChecklistPage: states', () => {
  it('is busy and shows no items while the day loads', async () => {
    let resolve!: (response: Response) => void;
    const pending = new Promise<Response>((done) => (resolve = done));
    mockApi({ [dayUrl(TODAY)]: () => pending });
    renderChecklist();

    const section = await findDay();
    expect(section).toHaveAttribute('aria-busy', 'true');
    expect(within(section).queryByRole('checkbox')).not.toBeInTheDocument();

    resolve(jsonResponse(200, day(TODAY, [CALL])));
    expect(await within(section).findByRole('checkbox', { name: 'Call supplier' })).toBeVisible();
    expect(section).not.toHaveAttribute('aria-busy');
  });

  it('does not show the day before while another day loads', async () => {
    const user = userEvent.setup();
    let resolve!: (response: Response) => void;
    const pending = new Promise<Response>((done) => (resolve = done));
    mockApi({
      [dayUrl(TODAY)]: jsonResponse(200, day(TODAY, [CALL])),
      [dayUrl('2026-12-07')]: () => pending,
    });
    renderChecklist();
    await screen.findByRole('checkbox', { name: 'Call supplier' });

    await user.click(screen.getByRole('button', { name: 'Previous day' }));

    expect(await screen.findByRole('heading', { name: /Mon, Dec 7/ })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Call supplier' })).not.toBeInTheDocument();
    resolve(jsonResponse(200, day('2026-12-07')));
  });

  it('says what went wrong and loads again after Try again', async () => {
    const user = userEvent.setup();
    const server = dayServer(day(TODAY, [CALL]));
    mockApi({ [dayUrl(TODAY)]: jsonResponse(500, { error: 'internal' }) });
    renderChecklist();

    expect(await screen.findByText('Couldn’t load this day.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Tue, Dec 8/ })).toBeInTheDocument();

    mockApi({ [dayUrl(TODAY)]: server.route });
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('checkbox', { name: 'Call supplier' })).toBeInTheDocument();
    expect(screen.queryByText('Couldn’t load this day.')).not.toBeInTheDocument();
  });

  it('shows the board copy for an empty today', async () => {
    mockApi({ [dayUrl(TODAY)]: jsonResponse(200, day(TODAY)) });
    renderChecklist();

    expect(await screen.findByText('No to-dos yet. Add the first one for today.')).toBeInTheDocument();
  });

  it('says nothing was planned on an empty past day', async () => {
    mockApi({ [dayUrl('2026-12-07')]: jsonResponse(200, day('2026-12-07')) });
    renderChecklist('/checklist?date=2026-12-07');

    expect(await screen.findByText('Nothing was planned for this day.')).toBeInTheDocument();
    expect(screen.queryByText(/No to-dos yet/)).not.toBeInTheDocument();
  });

  it('says what to do on an empty future day', async () => {
    mockApi({ [dayUrl('2026-12-12')]: jsonResponse(200, day('2026-12-12')) });
    renderChecklist('/checklist?date=2026-12-12');

    expect(await screen.findByText('Nothing planned yet. Add a to-do or fill from a template.')).toBeInTheDocument();
    expect(screen.queryByText('Nothing was planned for this day.')).not.toBeInTheDocument();
  });

  it('shows no hint on a future day that has items', async () => {
    mockApi({ [dayUrl('2026-12-12')]: jsonResponse(200, day('2026-12-12', [CALL])) });
    renderChecklist('/checklist?date=2026-12-12');

    expect(await screen.findByRole('checkbox', { name: 'Call supplier' })).toBeInTheDocument();
    expect(screen.queryByText(/Nothing planned yet/)).not.toBeInTheDocument();
  });

  it('shows the future hint on no other day', async () => {
    mockApi({
      [dayUrl(TODAY)]: jsonResponse(200, day(TODAY)),
      [dayUrl('2026-12-07')]: jsonResponse(200, day('2026-12-07')),
    });
    renderChecklist();

    expect(await screen.findByText(/No to-dos yet/)).toBeInTheDocument();
    expect(screen.queryByText(/Nothing planned yet/)).not.toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Previous day' }));

    expect(await screen.findByText('Nothing was planned for this day.')).toBeInTheDocument();
    expect(screen.queryByText(/Nothing planned yet/)).not.toBeInTheDocument();
  });
});

describe('ChecklistPage: items', () => {
  it('ticks an item on the day being viewed and reloads that day', async () => {
    const user = userEvent.setup();
    const server = dayServer(day('2026-12-07', [CALL, GYM]));
    const fetchMock = mockApi({
      [dayUrl('2026-12-07')]: server.route,
      'PATCH /api/checklist/day-items/i-call': jsonResponse(200, { ...CALL, done: true }),
    });
    renderChecklist('/checklist?date=2026-12-07');
    const box = await screen.findByRole('checkbox', { name: 'Call supplier' });

    server.set([{ ...CALL, done: true }, GYM]);
    await user.click(box);

    await waitFor(() =>
      expect(calls(fetchMock, 'PATCH /api/checklist/day-items/i-call')).toEqual([{ done: true, on: '2026-12-07' }]),
    );
    await waitFor(() => expect(calls(fetchMock, dayUrl('2026-12-07'))).toHaveLength(2));
    expect(screen.getByRole('checkbox', { name: 'Call supplier' })).toBeChecked();
  });

  it('unticks an item with done false on the viewed day', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      [dayUrl('2026-12-07')]: jsonResponse(200, day('2026-12-07', [{ ...CALL, done: true }])),
      'PATCH /api/checklist/day-items/i-call': jsonResponse(200, CALL),
    });
    renderChecklist('/checklist?date=2026-12-07');

    await user.click(await screen.findByRole('checkbox', { name: 'Call supplier' }));

    await waitFor(() =>
      expect(calls(fetchMock, 'PATCH /api/checklist/day-items/i-call')).toEqual([{ done: false, on: '2026-12-07' }]),
    );
  });

  it('tags a carried item with the day it came from', async () => {
    mockApi({ [dayUrl(TODAY)]: jsonResponse(200, day(TODAY, [CARRIED, CALL])) });
    renderChecklist();

    const carried = await screen.findByRole('checkbox', { name: 'Renew domain' });
    expect(carried).toHaveAccessibleDescription('from Dec 5');
  });

  it('adds a to-do to the day being viewed', async () => {
    const user = userEvent.setup();
    const server = dayServer(day('2026-12-12'));
    const fetchMock = mockApi({
      [dayUrl('2026-12-12')]: server.route,
      'POST /api/checklist/days/2026-12-12/items': jsonResponse(201, dayItem('i-new', 'Buy flowers')),
    });
    renderChecklist('/checklist?date=2026-12-12');

    server.set([dayItem('i-new', 'Buy flowers')]);
    await user.type(await screen.findByRole('textbox', { name: 'Add a to-do' }), 'Buy flowers{Enter}');

    expect(await screen.findByRole('checkbox', { name: 'Buy flowers' })).toBeInTheDocument();
    expect(calls(fetchMock, 'POST /api/checklist/days/2026-12-12/items')).toEqual([{ text: 'Buy flowers' }]);
  });

  it('tells the owner when a tick fails and puts it back', async () => {
    const user = userEvent.setup();
    mockApi({
      [dayUrl('2026-12-07')]: jsonResponse(200, day('2026-12-07', [CALL])),
      'PATCH /api/checklist/day-items/i-call': jsonResponse(500, { error: 'internal' }),
    });
    renderChecklist('/checklist?date=2026-12-07');

    await user.click(await screen.findByRole('checkbox', { name: 'Call supplier' }));

    expect(await screen.findByText('Couldn’t update the to-do. Try again.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Call supplier' })).not.toBeChecked());
  });
});

describe('ChecklistPage: deleting', () => {
  it('deletes an own to-do with two taps, says so and reloads the day', async () => {
    const user = userEvent.setup();
    const server = dayServer(day('2026-12-07', [CARRIED, CALL, GYM, PACK]));
    const fetchMock = mockApi({
      [dayUrl('2026-12-07')]: server.route,
      'DELETE /api/checklist/day-items/i-gym': () => {
        server.set([CARRIED, CALL, PACK]);
        return jsonResponse(204);
      },
    });
    renderChecklist('/checklist?date=2026-12-07');

    await user.click(await screen.findByRole('button', { name: 'Delete Gym' }));
    expect(calls(fetchMock, 'DELETE /api/checklist/day-items/i-gym')).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Tap again to delete Gym' }));

    expect(await screen.findByText('To-do deleted')).toBeInTheDocument();
    expect(calls(fetchMock, 'DELETE /api/checklist/day-items/i-gym')).toHaveLength(1);
    await waitFor(() => expect(calls(fetchMock, dayUrl('2026-12-07'))).toHaveLength(2));
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Gym' })).not.toBeInTheDocument());
    expect(screen.getByRole('checkbox', { name: 'Pack parcels' })).toBeInTheDocument();
  });

  it('deletes a carried to-do and a lone own one', async () => {
    const user = userEvent.setup();
    const server = dayServer(day('2026-12-07', [CARRIED, CALL]));
    const fetchMock = mockApi({
      [dayUrl('2026-12-07')]: server.route,
      'DELETE /api/checklist/day-items/i-carried': () => {
        server.set([CALL]);
        return jsonResponse(204);
      },
      'DELETE /api/checklist/day-items/i-call': () => {
        server.set([]);
        return jsonResponse(204);
      },
    });
    renderChecklist('/checklist?date=2026-12-07');

    await user.click(await screen.findByRole('button', { name: 'Delete Renew domain' }));
    await user.click(screen.getByRole('button', { name: 'Tap again to delete Renew domain' }));
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Renew domain' })).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Delete Call supplier' }));
    await user.click(screen.getByRole('button', { name: 'Tap again to delete Call supplier' }));

    expect(await screen.findByText('Nothing was planned for this day.')).toBeInTheDocument();
    expect(calls(fetchMock, 'DELETE /api/checklist/day-items/i-carried')).toHaveLength(1);
    expect(calls(fetchMock, 'DELETE /api/checklist/day-items/i-call')).toHaveLength(1);
  });
});

describe('ChecklistPage: focus after deleting', () => {
  function deleting(items: DayItemView[]) {
    const server = dayServer(day('2026-12-07', items));
    mockApi({
      [dayUrl('2026-12-07')]: server.route,
      ...Object.fromEntries(
        items.map((one) => [
          `DELETE /api/checklist/day-items/${one.id}`,
          () => {
            server.set(items.filter((other) => other.id !== one.id));
            return jsonResponse(204);
          },
        ]),
      ),
    });
    renderChecklist('/checklist?date=2026-12-07');
  }

  async function remove(user: ReturnType<typeof userEvent.setup>, name: string) {
    await user.click(await screen.findByRole('button', { name: `Delete ${name}` }));
    await user.click(screen.getByRole('button', { name: `Tap again to delete ${name}` }));
    await screen.findByText('To-do deleted');
    await waitFor(() => expect(screen.queryByRole('checkbox', { name })).not.toBeInTheDocument());
  }

  it('goes to the next row, the previous one for the last row, and over a carried row', async () => {
    const user = userEvent.setup();
    deleting([CARRIED, CALL, GYM, PACK]);

    await remove(user, 'Renew domain');
    expect(screen.getByRole('checkbox', { name: 'Call supplier' })).toHaveFocus();

    await remove(user, 'Gym');
    expect(screen.getByRole('checkbox', { name: 'Pack parcels' })).toHaveFocus();

    await remove(user, 'Pack parcels');
    expect(screen.getByRole('checkbox', { name: 'Call supplier' })).toHaveFocus();
  });

  it('goes to the Add field when the day has no to-dos left', async () => {
    const user = userEvent.setup();
    deleting([GYM]);

    await remove(user, 'Gym');

    expect(screen.getByRole('textbox', { name: 'Add a to-do' })).toHaveFocus();
  });
});

describe('ChecklistPage: the note', () => {
  it('shows the note of the viewed day', async () => {
    mockApi({ [dayUrl('2026-12-07')]: jsonResponse(200, day('2026-12-07', [], 'Parcel came')) });
    renderChecklist('/checklist?date=2026-12-07');

    expect(await screen.findByText('Parcel came')).toBeInTheDocument();
  });

  it('shows the day’s saved note rendered, and saves an edit under Write', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      [dayUrl('2026-12-07')]: jsonResponse(200, day('2026-12-07', [], '**Parcel** came')),
      'PUT /api/checklist/days/2026-12-07/note': jsonResponse(204),
    });
    renderChecklist('/checklist?date=2026-12-07');
    expect((await screen.findByText('Parcel')).tagName).toBe('STRONG');
    expect(screen.queryByRole('textbox', { name: 'Note' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Write' }));
    const note = screen.getByRole('textbox', { name: 'Note' });
    expect(note).toHaveValue('**Parcel** came');
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: NOW });
    fireEvent.change(note, { target: { value: '**Parcel** came late' } });
    await vi.advanceTimersByTimeAsync(600);

    expect(calls(fetchMock, 'PUT /api/checklist/days/2026-12-07/note')).toEqual([{ body: '**Parcel** came late' }]);
  });

  it('saves an edited note of a past day to that day', async () => {
    const fetchMock = mockApi({
      [dayUrl('2026-12-07')]: jsonResponse(200, day('2026-12-07')),
      'PUT /api/checklist/days/2026-12-07/note': jsonResponse(204),
    });
    renderChecklist('/checklist?date=2026-12-07');
    const note = await screen.findByRole('textbox', { name: 'Note' });
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: NOW });

    fireEvent.change(note, { target: { value: 'Parcel came late' } });
    await vi.advanceTimersByTimeAsync(600);

    expect(calls(fetchMock, 'PUT /api/checklist/days/2026-12-07/note')).toEqual([{ body: 'Parcel came late' }]);
  });

  it('saves a waiting note to its own day when the owner moves to another day', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      [dayUrl('2026-12-07')]: jsonResponse(200, day('2026-12-07')),
      [dayUrl(TODAY)]: jsonResponse(200, day(TODAY)),
      'PUT /api/checklist/days/2026-12-07/note': jsonResponse(204),
    });
    renderChecklist('/checklist?date=2026-12-07');
    fireEvent.change(await screen.findByRole('textbox', { name: 'Note' }), {
      target: { value: 'Call back' },
    });

    await user.click(screen.getByRole('button', { name: 'Next day' }));

    await waitFor(() =>
      expect(calls(fetchMock, 'PUT /api/checklist/days/2026-12-07/note')).toEqual([{ body: 'Call back' }]),
    );
    expect(await screen.findByRole('heading', { name: /Tue, Dec 8/ })).toBeInTheDocument();
  });

  it('says so when a note sent as the owner leaves the day fails to save', async () => {
    const user = userEvent.setup();
    const saving = deferred();
    mockApi({
      [dayUrl('2026-12-07')]: jsonResponse(200, day('2026-12-07')),
      [dayUrl(TODAY)]: jsonResponse(200, day(TODAY)),
      'PUT /api/checklist/days/2026-12-07/note': () => saving.promise,
    });
    renderChecklist('/checklist?date=2026-12-07');
    fireEvent.change(await screen.findByRole('textbox', { name: 'Note' }), { target: { value: 'Call back' } });

    await user.click(screen.getByRole('button', { name: 'Next day' }));
    await screen.findByRole('heading', { name: /Tue, Dec 8/ });
    saving.resolve(jsonResponse(500, { error: 'internal' }));

    expect(await screen.findByText('Couldn’t save the note. Try again.')).toBeInTheDocument();
  });

  it('shows the note being saved when the owner comes back to the day before the save is over', async () => {
    const user = userEvent.setup();
    const saving = deferred();
    mockApi({
      // The server still has the old note until the save lands.
      [dayUrl('2026-12-07')]: () => jsonResponse(200, day('2026-12-07', [], 'Parcel came')),
      [dayUrl(TODAY)]: jsonResponse(200, day(TODAY)),
      'PUT /api/checklist/days/2026-12-07/note': () => saving.promise,
    });
    renderChecklist('/checklist?date=2026-12-07');
    await screen.findByText('Parcel came');
    await user.click(screen.getByRole('tab', { name: 'Write' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Note' }), { target: { value: 'Parcel came late' } });

    await user.click(screen.getByRole('button', { name: 'Next day' }));
    await screen.findByRole('heading', { name: /Tue, Dec 8/ });
    await user.click(screen.getByRole('button', { name: 'Previous day' }));

    expect(await screen.findByText('Parcel came late')).toBeInTheDocument();
    saving.resolve(jsonResponse(204));
  });

  it('puts the old note back when the save fails, so the day shows what is stored', async () => {
    const user = userEvent.setup();
    const saving = deferred();
    mockApi({
      [dayUrl('2026-12-07')]: () => jsonResponse(200, day('2026-12-07', [], 'Parcel came')),
      [dayUrl(TODAY)]: jsonResponse(200, day(TODAY)),
      'PUT /api/checklist/days/2026-12-07/note': () => saving.promise,
    });
    renderChecklist('/checklist?date=2026-12-07');
    await screen.findByText('Parcel came');
    await user.click(screen.getByRole('tab', { name: 'Write' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Note' }), { target: { value: 'Parcel came late' } });
    await user.click(screen.getByRole('button', { name: 'Next day' }));
    await screen.findByRole('heading', { name: /Tue, Dec 8/ });
    saving.resolve(jsonResponse(500, { error: 'internal' }));
    await screen.findByText('Couldn’t save the note. Try again.');

    await user.click(screen.getByRole('button', { name: 'Previous day' }));

    expect(await screen.findByText('Parcel came')).toBeInTheDocument();
    expect(screen.queryByText('Parcel came late')).not.toBeInTheDocument();
  });

  it('sends a waiting note with keepalive when the page is left, and an ordinary save without it', async () => {
    const fetchMock = mockApi({
      [dayUrl('2026-12-07')]: jsonResponse(200, day('2026-12-07')),
      'PUT /api/checklist/days/2026-12-07/note': jsonResponse(204),
    });
    renderChecklist('/checklist?date=2026-12-07');
    const note = await screen.findByRole('textbox', { name: 'Note' });
    const puts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT').map(([, init]) => init);

    fireEvent.change(note, { target: { value: 'Call back' } });
    fireEvent(window, new Event('pagehide'));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0]).toMatchObject({ keepalive: true });

    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: NOW });
    fireEvent.change(note, { target: { value: 'Call back later' } });
    await vi.advanceTimersByTimeAsync(600);
    expect(puts()).toHaveLength(2);
    expect(puts()[1]).not.toHaveProperty('keepalive');
  });
});

describe('ChecklistPage: order', () => {
  const OWN = [CALL, GYM, PACK];
  const reorderUrl = 'POST /api/checklist/days/2026-12-07/reorder';

  function order() {
    return screen
      .getAllByRole('checkbox')
      .map((box) => (box as HTMLElement).textContent?.replace(/from Dec \d+/, '').trim());
  }

  it('moves an item down with its Move down button and saves the own items in the new order', async () => {
    const user = userEvent.setup();
    const server = dayServer(day('2026-12-07', [CARRIED, ...OWN]));
    const fetchMock = mockApi({
      [dayUrl('2026-12-07')]: server.route,
      [reorderUrl]: jsonResponse(204),
    });
    renderChecklist('/checklist?date=2026-12-07');
    await screen.findByRole('checkbox', { name: 'Call supplier' });

    server.set([CARRIED, GYM, CALL, PACK]);
    const group = screen.getByRole('group', { name: 'Call supplier' });
    await user.click(within(group).getByRole('button', { name: 'Move down' }));

    await waitFor(() => expect(calls(fetchMock, reorderUrl)).toEqual([{ ids: ['i-gym', 'i-call', 'i-pack'] }]));
    expect(order()).toEqual(['Renew domain', 'Gym', 'Call supplier', 'Pack parcels']);
  });

  it('has no drop shadow on the Move buttons tray', async () => {
    const server = dayServer(day('2026-12-07', OWN));
    mockApi({ [dayUrl('2026-12-07')]: server.route });
    renderChecklist('/checklist?date=2026-12-07');
    await screen.findByRole('checkbox', { name: 'Call supplier' });

    const group = screen.getByRole('group', { name: 'Call supplier' });
    expect(group.className).not.toMatch(/shadow/);
  });

  it('moves an item up with its Move up button', async () => {
    const user = userEvent.setup();
    const server = dayServer(day('2026-12-07', OWN));
    const fetchMock = mockApi({
      [dayUrl('2026-12-07')]: server.route,
      [reorderUrl]: jsonResponse(204),
    });
    renderChecklist('/checklist?date=2026-12-07');
    await screen.findByRole('checkbox', { name: 'Pack parcels' });

    server.set([CALL, PACK, GYM]);
    const group = screen.getByRole('group', { name: 'Pack parcels' });
    await user.click(within(group).getByRole('button', { name: 'Move up' }));

    await waitFor(() => expect(calls(fetchMock, reorderUrl)).toEqual([{ ids: ['i-call', 'i-pack', 'i-gym'] }]));
    expect(order()).toEqual(['Call supplier', 'Pack parcels', 'Gym']);
  });

  it('reorders from the keyboard alone', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      [dayUrl('2026-12-07')]: jsonResponse(200, day('2026-12-07', OWN)),
      [reorderUrl]: jsonResponse(204),
    });
    renderChecklist('/checklist?date=2026-12-07');
    const group = await screen.findByRole('group', { name: 'Call supplier' });
    const down = within(group).getByRole('button', { name: 'Move down' });

    // From the checkbox, Tab passes Delete, skips the disabled Move up and lands on Move down.
    screen.getByRole('checkbox', { name: 'Call supplier' }).focus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Delete Call supplier' })).toHaveFocus();
    await user.tab();
    expect(down).toHaveFocus();
    await user.keyboard('{Enter}');

    await waitFor(() => expect(calls(fetchMock, reorderUrl)).toEqual([{ ids: ['i-gym', 'i-call', 'i-pack'] }]));
  });

  it('cannot move the first item up or the last item down', async () => {
    mockApi({ [dayUrl('2026-12-07')]: jsonResponse(200, day('2026-12-07', OWN)) });
    renderChecklist('/checklist?date=2026-12-07');

    const first = await screen.findByRole('group', { name: 'Call supplier' });
    const last = screen.getByRole('group', { name: 'Pack parcels' });
    expect(within(first).getByRole('button', { name: 'Move up' })).toBeDisabled();
    expect(within(first).getByRole('button', { name: 'Move down' })).toBeEnabled();
    expect(within(last).getByRole('button', { name: 'Move down' })).toBeDisabled();
    expect(within(last).getByRole('button', { name: 'Move up' })).toBeEnabled();
  });

  it('gives carried items no move buttons, and a lone own item none either', async () => {
    mockApi({ [dayUrl('2026-12-07')]: jsonResponse(200, day('2026-12-07', [CARRIED, CALL])) });
    renderChecklist('/checklist?date=2026-12-07');

    await screen.findByRole('checkbox', { name: 'Renew domain' });
    expect(screen.queryByRole('button', { name: /Move/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Renew domain' })).not.toBeInTheDocument();
  });

  it('can reorder a future day too', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      [dayUrl('2026-12-12')]: jsonResponse(200, day('2026-12-12', [CALL, GYM])),
      'POST /api/checklist/days/2026-12-12/reorder': jsonResponse(204),
    });
    renderChecklist('/checklist?date=2026-12-12');

    const group = await screen.findByRole('group', { name: 'Call supplier' });
    await user.click(within(group).getByRole('button', { name: 'Move down' }));

    await waitFor(() =>
      expect(calls(fetchMock, 'POST /api/checklist/days/2026-12-12/reorder')).toEqual([{ ids: ['i-gym', 'i-call'] }]),
    );
  });

  it('reloads the day and says so when the server refuses the order', async () => {
    const user = userEvent.setup();
    const server = dayServer(day('2026-12-07', OWN));
    const fetchMock = mockApi({
      [dayUrl('2026-12-07')]: server.route,
      [reorderUrl]: jsonResponse(400, { error: 'invalid_reorder' }),
    });
    renderChecklist('/checklist?date=2026-12-07');
    const group = await screen.findByRole('group', { name: 'Call supplier' });

    await user.click(within(group).getByRole('button', { name: 'Move down' }));

    expect(await screen.findByText('Couldn’t save the order. Try again.')).toBeInTheDocument();
    await waitFor(() => expect(calls(fetchMock, dayUrl('2026-12-07'))).toHaveLength(2));
    await waitFor(() => expect(order()).toEqual(['Call supplier', 'Gym', 'Pack parcels']));
  });

  it('says so at once when saving fails, without waiting for the reload, then shows the server’s order', async () => {
    const user = userEvent.setup();
    let reload: (response: Response) => void = () => {};
    let loads = 0;
    mockApi({
      [dayUrl('2026-12-07')]: () =>
        ++loads === 1
          ? jsonResponse(200, day('2026-12-07', OWN))
          : new Promise<Response>((resolve) => (reload = resolve)),
      [reorderUrl]: jsonResponse(400, { error: 'invalid_reorder' }),
    });
    renderChecklist('/checklist?date=2026-12-07');
    const group = await screen.findByRole('group', { name: 'Call supplier' });

    await user.click(within(group).getByRole('button', { name: 'Move down' }));

    expect(await screen.findByText('Couldn’t save the order. Try again.')).toBeInTheDocument();
    await waitFor(() => expect(loads).toBe(2));
    // The refused order is gone while the reload is still on its way.
    expect(order()).toEqual(['Call supplier', 'Gym', 'Pack parcels']);
    reload(jsonResponse(200, day('2026-12-07', OWN)));
    await waitFor(() => expect(order()).toEqual(['Call supplier', 'Gym', 'Pack parcels']));
  });

  const pause = () => new Promise((resolve) => setTimeout(resolve, 30));

  it('puts the old order back when saving fails and the reload fails too', async () => {
    const user = userEvent.setup();
    let loads = 0;
    mockApi({
      [dayUrl('2026-12-07')]: () =>
        ++loads === 1 ? jsonResponse(200, day('2026-12-07', OWN)) : Promise.reject(new Error('offline')),
      [reorderUrl]: jsonResponse(400, { error: 'invalid_reorder' }),
    });
    renderChecklist('/checklist?date=2026-12-07');
    const group = await screen.findByRole('group', { name: 'Call supplier' });

    await user.click(within(group).getByRole('button', { name: 'Move down' }));

    expect(await screen.findByText('Couldn’t save the order. Try again.')).toBeInTheDocument();
    await waitFor(() => expect(loads).toBeGreaterThanOrEqual(2));
    await pause();
    expect(order()).toEqual(['Call supplier', 'Gym', 'Pack parcels']);
  });

  describe('overlapping saves', () => {
    const down = async (name: string) =>
      within(await screen.findByRole('group', { name })).getByRole('button', { name: 'Move down' });

    it('keeps both moves and loads the day once, after the last save', async () => {
      const user = userEvent.setup();
      const server = dayServer(day('2026-12-07', OWN));
      const first = deferred();
      const second = deferred();
      const fetchMock = mockApi({
        [dayUrl('2026-12-07')]: server.route,
        [reorderUrl]: vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise),
      });
      renderChecklist('/checklist?date=2026-12-07');

      await user.click(await down('Call supplier'));
      await user.click(await down('Call supplier'));
      expect(order()).toEqual(['Gym', 'Pack parcels', 'Call supplier']);

      first.resolve(jsonResponse(204));
      await pause();
      expect(order()).toEqual(['Gym', 'Pack parcels', 'Call supplier']);
      expect(calls(fetchMock, dayUrl('2026-12-07'))).toHaveLength(1);

      server.set([GYM, PACK, CALL]);
      second.resolve(jsonResponse(204));
      await waitFor(() => expect(calls(fetchMock, dayUrl('2026-12-07'))).toHaveLength(2));
      await waitFor(() => expect(order()).toEqual(['Gym', 'Pack parcels', 'Call supplier']));
    });

    it('says so once for the failed save and ends in the server’s order when a later one works', async () => {
      const user = userEvent.setup();
      const server = dayServer(day('2026-12-07', OWN));
      const first = deferred();
      const second = deferred();
      const fetchMock = mockApi({
        [dayUrl('2026-12-07')]: server.route,
        [reorderUrl]: vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise),
      });
      renderChecklist('/checklist?date=2026-12-07');

      await user.click(await down('Call supplier'));
      await user.click(await down('Call supplier'));

      first.resolve(jsonResponse(400, { error: 'invalid_reorder' }));
      expect(await screen.findByText('Couldn’t save the order. Try again.')).toBeInTheDocument();
      expect(order()).toEqual(['Gym', 'Pack parcels', 'Call supplier']);
      expect(calls(fetchMock, dayUrl('2026-12-07'))).toHaveLength(1);

      server.set([GYM, PACK, CALL]);
      second.resolve(jsonResponse(204));
      await waitFor(() => expect(calls(fetchMock, dayUrl('2026-12-07'))).toHaveLength(2));
      await waitFor(() => expect(order()).toEqual(['Gym', 'Pack parcels', 'Call supplier']));
      expect(screen.getAllByText('Couldn’t save the order. Try again.')).toHaveLength(1);
    });
  });

  it('says the same when the order cannot be saved for another reason', async () => {
    const user = userEvent.setup();
    mockApi({
      [dayUrl('2026-12-07')]: jsonResponse(200, day('2026-12-07', OWN)),
      [reorderUrl]: new Error('offline'),
    });
    renderChecklist('/checklist?date=2026-12-07');
    const group = await screen.findByRole('group', { name: 'Call supplier' });

    await user.click(within(group).getByRole('button', { name: 'Move down' }));

    expect(await screen.findByText('Couldn’t save the order. Try again.')).toBeInTheDocument();
    await waitFor(() => expect(order()).toEqual(['Call supplier', 'Gym', 'Pack parcels']));
  });
});

describe('ChecklistPage: previews', () => {
  const FUTURE = '2026-12-12';
  const STRETCH = dayItem('preview:ti-stretch', 'Stretch', { preview: true, templateItemId: 'ti-stretch' });
  const STORED_STRETCH = dayItem('i-stretch', 'Stretch', { templateItemId: 'ti-stretch' });
  const tickUrl = `PATCH /api/checklist/days/${FUTURE}/template-items/ti-stretch`;
  const deleteUrl = `DELETE /api/checklist/days/${FUTURE}/template-items/ti-stretch`;
  const PREVIEW_LINE = 'Preview: templates add these when the day starts.';

  /** The names of the day's to-dos, top to bottom. */
  function names() {
    return screen
      .getAllByRole('checkbox')
      .map((box) => document.getElementById(box.getAttribute('aria-labelledby')!)!.textContent);
  }

  const follows = (before: Element, after: Element) =>
    Boolean(before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING);

  it('shows a future day’s template to-dos as a preview after the day’s own ones, without drag handles', async () => {
    mockApi({ [dayUrl(FUTURE)]: jsonResponse(200, day(FUTURE, [CALL, GYM, STRETCH])) });
    renderChecklist(`/checklist?date=${FUTURE}`);

    const stretch = await screen.findByRole('checkbox', { name: 'Stretch' });
    const line = screen.getByText(PREVIEW_LINE);
    expect(stretch).toHaveAccessibleDescription('Preview');
    expect(follows(screen.getByRole('checkbox', { name: 'Gym' }), line)).toBe(true);
    expect(follows(line, stretch)).toBe(true);
    expect(screen.getByRole('button', { name: 'Delete Stretch' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Stretch' })).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Call supplier' })).toBeInTheDocument();
  });

  it('shows no preview line when the day has no preview to-do', async () => {
    mockApi({ [dayUrl(FUTURE)]: jsonResponse(200, day(FUTURE, [CALL])) });
    renderChecklist(`/checklist?date=${FUTURE}`);

    await screen.findByRole('checkbox', { name: 'Call supplier' });
    expect(screen.queryByText(PREVIEW_LINE)).not.toBeInTheDocument();
  });

  it('ticks a preview to-do through its template item and reloads the day', async () => {
    const user = userEvent.setup();
    const server = dayServer(day(FUTURE, [STRETCH]));
    const fetchMock = mockApi({
      [dayUrl(FUTURE)]: server.route,
      [tickUrl]: () => {
        server.set([{ ...STORED_STRETCH, done: true }]);
        return jsonResponse(200, { ...STORED_STRETCH, done: true });
      },
    });
    renderChecklist(`/checklist?date=${FUTURE}`);

    await user.click(await screen.findByRole('checkbox', { name: 'Stretch' }));

    await waitFor(() => expect(calls(fetchMock, tickUrl)).toEqual([{ done: true }]));
    await waitFor(() => expect(calls(fetchMock, dayUrl(FUTURE))).toHaveLength(2));
    await waitFor(() => expect(screen.queryByText(PREVIEW_LINE)).not.toBeInTheDocument());
    expect(screen.getByRole('checkbox', { name: 'Stretch' })).toBeChecked();
  });

  it('keeps focus on a ticked preview once it comes back stored, with its new id', async () => {
    const user = userEvent.setup();
    const WATER = dayItem('preview:ti-water', 'Water', { preview: true, templateItemId: 'ti-water' });
    const STORED_WATER = dayItem('i-water', 'Water', { templateItemId: 'ti-water' });
    const server = dayServer(day(FUTURE, [STRETCH, WATER]));
    mockApi({
      [dayUrl(FUTURE)]: server.route,
      [tickUrl]: () => {
        server.set([{ ...STORED_STRETCH, done: true }, STORED_WATER]);
        return jsonResponse(200, { ...STORED_STRETCH, done: true });
      },
    });
    renderChecklist(`/checklist?date=${FUTURE}`);

    await user.click(await screen.findByRole('checkbox', { name: 'Stretch' }));

    await waitFor(() => expect(screen.queryByText(PREVIEW_LINE)).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Stretch' })).toHaveFocus());
    expect(screen.getByRole('checkbox', { name: 'Stretch' })).toBeChecked();
  });

  it('removes a preview to-do with two taps through its template item', async () => {
    const user = userEvent.setup();
    const server = dayServer(day(FUTURE, [STRETCH]));
    const fetchMock = mockApi({
      [dayUrl(FUTURE)]: server.route,
      [deleteUrl]: () => {
        server.set([]);
        return jsonResponse(204);
      },
    });
    renderChecklist(`/checklist?date=${FUTURE}`);

    await user.click(await screen.findByRole('button', { name: 'Delete Stretch' }));
    expect(calls(fetchMock, deleteUrl)).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Tap again to delete Stretch' }));

    expect(await screen.findByText('To-do deleted')).toBeInTheDocument();
    expect(calls(fetchMock, deleteUrl)).toHaveLength(1);
    await waitFor(() => expect(calls(fetchMock, dayUrl(FUTURE))).toHaveLength(2));
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Stretch' })).not.toBeInTheDocument());
  });

  it('reloads the day and says so when a preview to-do is no longer planned', async () => {
    const user = userEvent.setup();
    const server = dayServer(day(FUTURE, [STRETCH]));
    const fetchMock = mockApi({
      [dayUrl(FUTURE)]: server.route,
      [tickUrl]: () => {
        server.set([]);
        return jsonResponse(404, { error: 'not_found' });
      },
    });
    renderChecklist(`/checklist?date=${FUTURE}`);

    await user.click(await screen.findByRole('checkbox', { name: 'Stretch' }));

    expect(await screen.findByText('Couldn’t update the to-do. Try again.')).toBeInTheDocument();
    await waitFor(() => expect(calls(fetchMock, dayUrl(FUTURE))).toHaveLength(2));
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Stretch' })).not.toBeInTheDocument());
  });

  it('keeps carried to-dos on top and lets only the day’s own be moved', async () => {
    const user = userEvent.setup();
    const reorder = deferred();
    const fetchMock = mockApi({
      [dayUrl(FUTURE)]: jsonResponse(200, day(FUTURE, [CARRIED, CALL, GYM, STRETCH])),
      [`POST /api/checklist/days/${FUTURE}/reorder`]: () => reorder.promise,
    });
    renderChecklist(`/checklist?date=${FUTURE}`);
    await screen.findByRole('checkbox', { name: 'Stretch' });

    expect(names()).toEqual(['Renew domain', 'Call supplier', 'Gym', 'Stretch']);
    expect(screen.queryByRole('group', { name: 'Renew domain' })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Stretch' })).not.toBeInTheDocument();

    await user.click(
      within(screen.getByRole('group', { name: 'Call supplier' })).getByRole('button', { name: 'Move down' }),
    );

    // While the save is on its way the carried row is still first and the preview row still last.
    expect(names()).toEqual(['Renew domain', 'Gym', 'Call supplier', 'Stretch']);
    expect(screen.getByText(PREVIEW_LINE)).toBeInTheDocument();
    expect(calls(fetchMock, `POST /api/checklist/days/${FUTURE}/reorder`)).toEqual([{ ids: ['i-gym', 'i-call'] }]);
    reorder.resolve(jsonResponse(204));
  });

  describe('Fill from template', () => {
    it('is offered from today on, and not on past days', async () => {
      mockApi({
        [dayUrl('2026-12-07')]: jsonResponse(200, day('2026-12-07')),
        [dayUrl(TODAY)]: jsonResponse(200, day(TODAY)),
        [dayUrl(FUTURE)]: jsonResponse(200, day(FUTURE)),
      });
      const past = renderChecklist('/checklist?date=2026-12-07');
      await screen.findByText('Nothing was planned for this day.');
      expect(screen.queryByRole('button', { name: 'Fill from template' })).not.toBeInTheDocument();
      past.unmount();

      const today = renderChecklist();
      expect(await screen.findByRole('button', { name: 'Fill from template' })).toBeInTheDocument();
      today.unmount();

      renderChecklist(`/checklist?date=${FUTURE}`);
      expect(await screen.findByRole('button', { name: 'Fill from template' })).toBeInTheDocument();
    });

    it('fills the day from the chosen template and shows its to-dos', async () => {
      const user = userEvent.setup();
      const server = dayServer(day(FUTURE));
      const fetchMock = mockApi({
        [dayUrl(FUTURE)]: server.route,
        'GET /api/checklist/templates': jsonResponse(200, [MORNING]),
        [`POST /api/checklist/days/${FUTURE}/fill`]: jsonResponse(200, {
          added: 1,
          day: day(FUTURE, [STORED_STRETCH]),
        }),
      });
      renderChecklist(`/checklist?date=${FUTURE}`);

      await user.click(await screen.findByRole('button', { name: 'Fill from template' }));
      await user.click(await screen.findByRole('button', { name: /Morning routine/ }));

      expect(await screen.findByText('Filled from Morning routine.')).toBeInTheDocument();
      expect(calls(fetchMock, `POST /api/checklist/days/${FUTURE}/fill`)).toEqual([{ templateId: 't-morning' }]);
      expect(await screen.findByRole('checkbox', { name: 'Stretch' })).toBeInTheDocument();
    });
  });

  it('links to Templates', async () => {
    mockApi({ [dayUrl(TODAY)]: jsonResponse(200, day(TODAY)) });
    renderChecklist();

    expect(screen.getByRole('link', { name: 'Templates' })).toHaveAttribute('href', '/checklist/templates');
    await findDay();
  });
});

describe('ChecklistPage: overlapping ticks', () => {
  const DATE = '2026-12-07';
  const patchOf = (id: string) => `PATCH /api/checklist/day-items/${id}`;
  const failed = () => jsonResponse(500, { error: 'internal' });

  it('puts back only the to-do whose save failed and reloads the day once the last save is over', async () => {
    const user = userEvent.setup();
    const saves = [deferred(), deferred()];
    const server = dayServer(day(DATE, [CALL, GYM]));
    const fetchMock = mockApi({
      [dayUrl(DATE)]: server.route,
      [patchOf('i-call')]: () => saves[0]!.promise,
      [patchOf('i-gym')]: () => saves[1]!.promise,
    });
    renderChecklist(`/checklist?date=${DATE}`);
    await user.click(await screen.findByRole('checkbox', { name: 'Call supplier' }));
    await user.click(screen.getByRole('checkbox', { name: 'Gym' }));

    saves[0]!.resolve(failed());

    expect(await screen.findByText('Couldn’t update the to-do. Try again.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Call supplier' })).not.toBeChecked());
    expect(screen.getByRole('checkbox', { name: 'Gym' })).toBeChecked();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(calls(fetchMock, dayUrl(DATE))).toHaveLength(1);

    server.set([CALL, { ...GYM, done: true }]);
    saves[1]!.resolve(jsonResponse(200, { ...GYM, done: true }));
    await waitFor(() => expect(calls(fetchMock, dayUrl(DATE))).toHaveLength(2));
    expect(screen.getByRole('checkbox', { name: 'Gym' })).toBeChecked();
  });

  it('waits for a stored to-do’s save before reloading after a preview to-do is ticked', async () => {
    const user = userEvent.setup();
    const future = '2026-12-12';
    const preview = dayItem('preview:ti-stretch', 'Stretch', { preview: true, templateItemId: 'ti-stretch' });
    const stored = dayItem('i-stretch', 'Stretch', { templateItemId: 'ti-stretch' });
    const held = deferred();
    const fetchMock = mockApi({
      [dayUrl(future)]: jsonResponse(200, day(future, [CALL, preview])),
      [patchOf('i-call')]: () => held.promise,
      [`PATCH /api/checklist/days/${future}/template-items/ti-stretch`]: jsonResponse(200, { ...stored, done: true }),
    });
    renderChecklist(`/checklist?date=${future}`);
    await user.click(await screen.findByRole('checkbox', { name: 'Call supplier' }));
    await user.click(screen.getByRole('checkbox', { name: 'Stretch' }));

    await waitFor(() =>
      expect(calls(fetchMock, `PATCH /api/checklist/days/${future}/template-items/ti-stretch`)).toHaveLength(1),
    );
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(calls(fetchMock, dayUrl(future))).toHaveLength(1);

    held.resolve(jsonResponse(200, { ...CALL, done: true }));
    await waitFor(() => expect(calls(fetchMock, dayUrl(future))).toHaveLength(2));
  });

  it('reloads the day once when two failing saves end together', async () => {
    const user = userEvent.setup();
    const saves = [deferred(), deferred()];
    const fetchMock = mockApi({
      [dayUrl(DATE)]: jsonResponse(200, day(DATE, [CALL, GYM])),
      [patchOf('i-call')]: () => saves[0]!.promise,
      [patchOf('i-gym')]: () => saves[1]!.promise,
    });
    renderChecklist(`/checklist?date=${DATE}`);
    await user.click(await screen.findByRole('checkbox', { name: 'Call supplier' }));
    await user.click(screen.getByRole('checkbox', { name: 'Gym' }));

    saves[0]!.resolve(failed());
    saves[1]!.resolve(failed());

    await waitFor(() => expect(calls(fetchMock, dayUrl(DATE))).toHaveLength(2));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(calls(fetchMock, dayUrl(DATE))).toHaveLength(2);
    expect(screen.getByRole('checkbox', { name: 'Call supplier' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Gym' })).not.toBeChecked();
  });
});
