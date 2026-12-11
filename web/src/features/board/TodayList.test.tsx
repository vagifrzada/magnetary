import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse, mockApi } from '../../test-utils';
import {
  boardRoutes,
  DAY,
  dayServer,
  deferred,
  NOW,
  renderBoard,
  requestsTo,
  TODAY,
  URLS,
} from './boardFixtures';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function findToday() {
  return screen.findByRole('region', { name: 'Today' });
}

describe('TodayList', () => {
  it('lists today’s to-dos and tags a carried one with the day it came from', async () => {
    mockApi(boardRoutes());
    renderBoard();

    const today = await findToday();
    const domain = await within(today).findByRole('checkbox', { name: 'Renew domain' });
    expect(domain).toHaveAttribute('aria-checked', 'false');
    expect(domain).toHaveAccessibleDescription('from Dec 7');
    expect(within(today).getByRole('checkbox', { name: 'Call supplier' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(within(today).getByRole('checkbox', { name: 'Gym' })).not.toHaveAccessibleDescription();
  });

  it('marks the section busy while the day loads, with the rest of the board shown', async () => {
    const day = deferred();
    mockApi(boardRoutes({ [URLS.day]: () => day.promise }));
    renderBoard();

    expect(await screen.findByRole('region', { name: 'Net worth' })).toBeInTheDocument();
    const today = await findToday();
    expect(today).toHaveAttribute('aria-busy', 'true');
    expect(within(today).queryByRole('checkbox')).not.toBeInTheDocument();

    day.resolve(jsonResponse(200, DAY));

    expect(await within(today).findByRole('checkbox', { name: 'Gym' })).toBeInTheDocument();
    expect(today).not.toHaveAttribute('aria-busy');
  });

  it('shows a section error with Try again when the day fails, and the rest of the board still renders', async () => {
    const user = userEvent.setup();
    let calls = 0;
    mockApi(
      boardRoutes({
        [URLS.day]: () =>
          ++calls === 1 ? jsonResponse(500, { error: 'internal' }) : jsonResponse(200, DAY),
      }),
    );
    renderBoard();

    const today = await findToday();
    expect(await within(today).findByText('Couldn’t load this section.')).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Net worth' })).toBeInTheDocument();
    expect(await screen.findByRole('checkbox', { name: 'Claude' })).toBeInTheDocument();

    await user.click(within(today).getByRole('button', { name: 'Try again' }));

    expect(await within(today).findByRole('checkbox', { name: 'Gym' })).toBeInTheDocument();
    expect(within(today).queryByText('Couldn’t load this section.')).not.toBeInTheDocument();
  });

  it('says how to start when the day has no to-dos', async () => {
    mockApi(boardRoutes({ [URLS.day]: jsonResponse(200, { date: TODAY, items: [], note: '' }) }));
    renderBoard();

    const today = await findToday();
    expect(
      await within(today).findByText('No to-dos yet. Add the first one for today.'),
    ).toBeInTheDocument();
    expect(within(today).getByRole('textbox', { name: 'Add a to-do' })).toBeInTheDocument();
  });

  describe('ticking', () => {
    it('ticks a to-do for the viewed day, then reloads the day', async () => {
      const user = userEvent.setup();
      const day = dayServer();
      const fetchMock = mockApi(
        boardRoutes({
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
      renderBoard();

      await user.click(await screen.findByRole('checkbox', { name: 'Gym' }));

      expect(requestsTo(fetchMock, 'PATCH /api/checklist/day-items/item-gym')).toEqual([
        { done: true, on: TODAY },
      ]);
      await waitFor(() => expect(requestsTo(fetchMock, URLS.day)).toHaveLength(2));
      expect(screen.getByRole('checkbox', { name: 'Gym' })).toHaveAttribute('aria-checked', 'true');
    });

    it('shows the tick before the server answers', async () => {
      const user = userEvent.setup();
      const day = dayServer();
      const patch = deferred();
      const fetchMock = mockApi(
        boardRoutes({
          [URLS.day]: day.route,
          'PATCH /api/checklist/day-items/item-gym': () => patch.promise,
        }),
      );
      renderBoard();
      const gym = await screen.findByRole('checkbox', { name: 'Gym' });

      await user.click(gym);

      await waitFor(() => expect(gym).toHaveAttribute('aria-checked', 'true'));
      day.tick('item-gym', true);
      patch.resolve(
        jsonResponse(200, { id: 'item-gym', text: 'Gym', done: true, carriedFrom: null }),
      );
      await waitFor(() => expect(requestsTo(fetchMock, URLS.day)).toHaveLength(2));
      expect(screen.getByRole('checkbox', { name: 'Gym' })).toHaveAttribute('aria-checked', 'true');
    });

    it('ticks a carried to-do on the viewed day, not the day it came from', async () => {
      const user = userEvent.setup();
      const day = dayServer();
      const fetchMock = mockApi(
        boardRoutes({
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
      renderBoard();

      await user.click(await screen.findByRole('checkbox', { name: 'Renew domain' }));

      expect(requestsTo(fetchMock, 'PATCH /api/checklist/day-items/item-domain')).toEqual([
        { done: true, on: TODAY },
      ]);
      await waitFor(() => expect(requestsTo(fetchMock, URLS.day)).toHaveLength(2));
      const domain = screen.getByRole('checkbox', { name: 'Renew domain' });
      expect(domain).toHaveAttribute('aria-checked', 'true');
      expect(domain).toHaveAccessibleDescription('from Dec 7');
    });

    it('unticks a done to-do', async () => {
      const user = userEvent.setup();
      const day = dayServer();
      const fetchMock = mockApi(
        boardRoutes({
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
      renderBoard();

      await user.click(await screen.findByRole('checkbox', { name: 'Call supplier' }));

      expect(requestsTo(fetchMock, 'PATCH /api/checklist/day-items/item-call')).toEqual([
        { done: false, on: TODAY },
      ]);
      await waitFor(() => expect(requestsTo(fetchMock, URLS.day)).toHaveLength(2));
      expect(screen.getByRole('checkbox', { name: 'Call supplier' })).toHaveAttribute(
        'aria-checked',
        'false',
      );
    });

    it('puts the tick back and says so when saving it fails', async () => {
      const user = userEvent.setup();
      mockApi(
        boardRoutes({ 'PATCH /api/checklist/day-items/item-gym': jsonResponse(500, { error: 'internal' }) }),
      );
      renderBoard();
      const gym = await screen.findByRole('checkbox', { name: 'Gym' });

      await user.click(gym);

      expect(await screen.findByText('Couldn’t update the to-do. Try again.')).toBeInTheDocument();
      await waitFor(() =>
        expect(screen.getByRole('checkbox', { name: 'Gym' })).toHaveAttribute(
          'aria-checked',
          'false',
        ),
      );
    });
  });

  describe('deleting', () => {
    const DELETE_GYM = 'DELETE /api/checklist/day-items/item-gym';

    function deletingServer() {
      const day = dayServer();
      const fetchMock = mockApi(
        boardRoutes({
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

    it('needs a second tap: the first only asks, the second deletes the to-do and says so', async () => {
      const user = userEvent.setup();
      const fetchMock = deletingServer();
      renderBoard();
      await user.click(await screen.findByRole('button', { name: 'Delete Gym' }));

      expect(requestsTo(fetchMock, DELETE_GYM)).toHaveLength(0);
      const confirm = screen.getByRole('button', { name: 'Tap again to delete Gym' });
      expect(confirm).toHaveTextContent('Tap again to delete');

      await user.click(confirm);

      expect(await screen.findByText('To-do deleted')).toBeInTheDocument();
      expect(requestsTo(fetchMock, DELETE_GYM)).toHaveLength(1);
      await waitFor(() =>
        expect(screen.queryByRole('checkbox', { name: 'Gym' })).not.toBeInTheDocument(),
      );
      expect(screen.getByRole('checkbox', { name: 'Call supplier' })).toBeInTheDocument();
    });

    it('deletes a to-do carried over from an earlier day', async () => {
      const user = userEvent.setup();
      const fetchMock = deletingServer();
      renderBoard();

      await user.click(await screen.findByRole('button', { name: 'Delete Renew domain' }));
      await user.click(screen.getByRole('button', { name: 'Tap again to delete Renew domain' }));

      expect(await screen.findByText('To-do deleted')).toBeInTheDocument();
      expect(requestsTo(fetchMock, 'DELETE /api/checklist/day-items/item-domain')).toHaveLength(1);
      await waitFor(() =>
        expect(screen.queryByRole('checkbox', { name: 'Renew domain' })).not.toBeInTheDocument(),
      );
    });

    it('goes back to Delete when the second tap does not come within 3 seconds', async () => {
      const fetchMock = deletingServer();
      renderBoard();
      const remove = await screen.findByRole('button', { name: 'Delete Gym' });
      vi.useRealTimers();
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: NOW });

      fireEvent.click(remove);
      expect(screen.getByRole('button', { name: 'Tap again to delete Gym' })).toBeInTheDocument();

      await act(() => vi.advanceTimersByTimeAsync(2999));
      expect(screen.getByRole('button', { name: 'Tap again to delete Gym' })).toBeInTheDocument();
      await act(() => vi.advanceTimersByTimeAsync(1));

      expect(screen.getByRole('button', { name: 'Delete Gym' })).toBeInTheDocument();
      expect(requestsTo(fetchMock, DELETE_GYM)).toHaveLength(0);
    });

    it('can be done from the keyboard', async () => {
      const user = userEvent.setup();
      const fetchMock = deletingServer();
      renderBoard();
      await user.click(await screen.findByRole('checkbox', { name: 'Gym' }));
      await user.tab();
      expect(screen.getByRole('button', { name: 'Delete Gym' })).toHaveFocus();

      await user.keyboard('{Enter}');
      await user.keyboard('{Enter}');

      expect(await screen.findByText('To-do deleted')).toBeInTheDocument();
      expect(requestsTo(fetchMock, DELETE_GYM)).toHaveLength(1);
    });

    it('keeps the to-do and says so when deleting fails', async () => {
      const user = userEvent.setup();
      mockApi(boardRoutes({ [DELETE_GYM]: jsonResponse(500, { error: 'internal' }) }));
      renderBoard();

      await user.click(await screen.findByRole('button', { name: 'Delete Gym' }));
      await user.click(screen.getByRole('button', { name: 'Tap again to delete Gym' }));

      expect(await screen.findByText('Couldn’t delete the to-do. Try again.')).toBeInTheDocument();
      expect(screen.getByRole('checkbox', { name: 'Gym' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Delete Gym' })).toBeEnabled();
    });

    it('moves focus to the next row’s checkbox, and to the previous one for the last row', async () => {
      const user = userEvent.setup();
      deletingServer();
      renderBoard();
      const confirm = async (name: string) => {
        await user.click(await screen.findByRole('button', { name: `Delete ${name}` }));
        await user.click(screen.getByRole('button', { name: `Tap again to delete ${name}` }));
        await screen.findByText('To-do deleted');
        await waitFor(() =>
          expect(screen.queryByRole('checkbox', { name })).not.toBeInTheDocument(),
        );
      };

      // Renew domain is first: focus goes to the row after it.
      await confirm('Renew domain');
      expect(screen.getByRole('checkbox', { name: 'Call supplier' })).toHaveFocus();

      // Gym is last: focus goes to the row before it.
      await confirm('Gym');
      expect(screen.getByRole('checkbox', { name: 'Call supplier' })).toHaveFocus();
    });

    it('moves focus to the Add field when the last to-do is deleted', async () => {
      const user = userEvent.setup();
      const day = dayServer({ ...DAY, items: [DAY.items[2]!] });
      mockApi(
        boardRoutes({
          [URLS.day]: day.route,
          [DELETE_GYM]: () => {
            day.remove('item-gym');
            return jsonResponse(204);
          },
        }),
      );
      renderBoard();

      await user.click(await screen.findByRole('button', { name: 'Delete Gym' }));
      await user.click(screen.getByRole('button', { name: 'Tap again to delete Gym' }));

      await screen.findByText('No to-dos yet. Add the first one for today.');
      expect(screen.getByRole('textbox', { name: 'Add a to-do' })).toHaveFocus();
    });

    it('leaves focus alone when it has moved elsewhere by the time the delete is done', async () => {
      const user = userEvent.setup();
      deletingServer();
      renderBoard();
      await user.click(await screen.findByRole('button', { name: 'Delete Gym' }));
      await user.click(screen.getByRole('button', { name: 'Tap again to delete Gym' }));
      const note = screen.getByRole('textbox', { name: 'Note' });
      note.focus();

      await screen.findByText('To-do deleted');

      expect(note).toHaveFocus();
    });

    it('reloads every day, since a carried to-do shows on other days too', async () => {
      const user = userEvent.setup();
      deletingServer();
      const { client } = renderBoard();
      const invalidate = vi.spyOn(client, 'invalidateQueries');

      await user.click(await screen.findByRole('button', { name: 'Delete Gym' }));
      await user.click(screen.getByRole('button', { name: 'Tap again to delete Gym' }));

      await screen.findByText('To-do deleted');
      expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toContainEqual(['day']);
    });
  });

  describe('adding', () => {
    const MILK = {
      id: 'item-milk',
      text: 'Buy milk',
      done: false,
      carriedFrom: null,
      templateItemId: null,
      preview: false,
    };

    it('adds a to-do on Enter and clears the input', async () => {
      const user = userEvent.setup();
      const day = dayServer();
      const fetchMock = mockApi(
        boardRoutes({
          [URLS.day]: day.route,
          [URLS.addItem]: () => {
            day.add(MILK);
            return jsonResponse(201, MILK);
          },
        }),
      );
      renderBoard();
      const input = await screen.findByRole('textbox', { name: 'Add a to-do' });

      await user.type(input, '  Buy milk {Enter}');

      expect(await screen.findByRole('checkbox', { name: 'Buy milk' })).toBeInTheDocument();
      expect(requestsTo(fetchMock, URLS.addItem)).toEqual([{ text: 'Buy milk' }]);
      expect(input).toHaveValue('');
      await waitFor(() => expect(requestsTo(fetchMock, URLS.day)).toHaveLength(2));
      expect(screen.getAllByRole('checkbox', { name: 'Buy milk' })).toHaveLength(1);
    });

    it('does nothing for a to-do of only spaces', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(boardRoutes());
      renderBoard();
      const input = await screen.findByRole('textbox', { name: 'Add a to-do' });

      await user.type(input, '   {Enter}');

      expect(requestsTo(fetchMock, URLS.addItem)).toHaveLength(0);
      expect(input).toHaveValue('   ');
    });

    it('adds once when Enter is pressed again while the first add is on its way', async () => {
      const user = userEvent.setup();
      const day = dayServer();
      const add = deferred();
      const fetchMock = mockApi(
        boardRoutes({ [URLS.day]: day.route, [URLS.addItem]: () => add.promise }),
      );
      renderBoard();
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
      mockApi(boardRoutes({ [URLS.addItem]: jsonResponse(500, { error: 'internal' }) }));
      renderBoard();
      const input = await screen.findByRole('textbox', { name: 'Add a to-do' });

      await user.type(input, 'Buy milk{Enter}');

      expect(await screen.findByText('Couldn’t add the to-do. Try again.')).toBeInTheDocument();
      expect(input).toHaveValue('Buy milk');
      expect(screen.queryByRole('checkbox', { name: 'Buy milk' })).not.toBeInTheDocument();
    });
  });

  describe('the note', () => {
    function useFakeClock() {
      vi.useRealTimers();
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: NOW });
    }

    it('shows the day’s note', async () => {
      mockApi(boardRoutes());
      renderBoard();

      expect(await screen.findByRole('textbox', { name: 'Note' })).toHaveValue(
        'Ask about the parcel',
      );
    });

    it('saves once, 600 ms after typing stops', async () => {
      const fetchMock = mockApi(boardRoutes({ [URLS.note]: jsonResponse(204) }));
      renderBoard();
      const note = await screen.findByRole('textbox', { name: 'Note' });
      useFakeClock();

      fireEvent.change(note, { target: { value: 'Ask about the parcel, call' } });
      await vi.advanceTimersByTimeAsync(400);
      fireEvent.change(note, { target: { value: 'Ask about the parcel, call Murad' } });
      await vi.advanceTimersByTimeAsync(599);

      expect(requestsTo(fetchMock, URLS.note)).toHaveLength(0);

      await vi.advanceTimersByTimeAsync(1);

      await vi.waitFor(() =>
        expect(requestsTo(fetchMock, URLS.note)).toEqual([
          { body: 'Ask about the parcel, call Murad' },
        ]),
      );
      await vi.advanceTimersByTimeAsync(2000);
      expect(requestsTo(fetchMock, URLS.note)).toHaveLength(1);
    });

    it('keeps the typed text and says so when saving fails', async () => {
      mockApi(boardRoutes({ [URLS.note]: jsonResponse(500, { error: 'internal' }) }));
      renderBoard();
      const note = await screen.findByRole('textbox', { name: 'Note' });
      useFakeClock();

      fireEvent.change(note, { target: { value: 'Call Murad' } });
      await vi.advanceTimersByTimeAsync(600);

      await vi.waitFor(() =>
        expect(screen.getByText('Couldn’t save the note. Try again.')).toBeInTheDocument(),
      );
      expect(note).toHaveValue('Call Murad');
    });

    it('saves a note still waiting to be saved when the board is left', async () => {
      const fetchMock = mockApi(boardRoutes({ [URLS.note]: jsonResponse(204) }));
      const { unmount } = renderBoard();
      const note = await screen.findByRole('textbox', { name: 'Note' });
      useFakeClock();

      fireEvent.change(note, { target: { value: 'Call Murad' } });
      await vi.advanceTimersByTimeAsync(100);
      unmount();

      await vi.waitFor(() =>
        expect(requestsTo(fetchMock, URLS.note)).toEqual([{ body: 'Call Murad' }]),
      );
    });
  });
});
