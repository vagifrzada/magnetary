import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse, mockApi } from '../../test-utils';
import {
  boardRoutes,
  boardView,
  deferred,
  NOW,
  renderBoard,
  requestsTo,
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

async function findBand() {
  return screen.findByRole('region', { name: 'Net worth' });
}

/** The loaded limits section (while the board loads, a placeholder section has the same name). */
async function findLimits() {
  await findBand();
  return screen.getByRole('region', { name: 'Limits' });
}

describe('BoardPage net worth band', () => {
  it('shows net worth, banks and crypto in USD', async () => {
    mockApi(boardRoutes());
    renderBoard();

    const band = await findBand();
    expect(within(band).getByLabelText('$12,430.00')).toBeInTheDocument();
    expect(within(band).getByText('Banks')).toBeInTheDocument();
    expect(within(band).getByLabelText('$4,200.00')).toBeInTheDocument();
    expect(within(band).getByText('Crypto')).toBeInTheDocument();
    expect(within(band).getByLabelText('$8,230.00')).toBeInTheDocument();
  });

  it('puts Banks and Crypto on one line without a middle dot', async () => {
    mockApi(boardRoutes());
    renderBoard();

    const band = await findBand();
    const banks = within(band).getByText('Banks');
    const line = banks.closest('p');
    expect(line).not.toBeNull();
    expect(within(line!).getByText('Crypto')).toBeInTheDocument();
    expect(line!.textContent).not.toContain('·');
  });

  it('asks for AZN amounts after the switch and shows them', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(boardRoutes());
    renderBoard();
    await findBand();

    await user.click(screen.getByRole('button', { name: 'AZN' }));

    const band = await findBand();
    expect(await within(band).findByLabelText('21,131.00 ₼')).toBeInTheDocument();
    expect(within(band).getByLabelText('7,140.00 ₼')).toBeInTheDocument();
    expect(within(band).getByLabelText('13,991.00 ₼')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.boardAzn)).toHaveLength(1);
  });

  it('keeps the USD amounts with their own symbol while the AZN board is on its way', async () => {
    const user = userEvent.setup();
    const azn = deferred();
    mockApi(boardRoutes({ [URLS.boardAzn]: () => azn.promise }));
    renderBoard();
    const band = await findBand();

    await user.click(screen.getByRole('button', { name: 'AZN' }));

    expect(within(band).getByLabelText('$12,430.00')).toBeInTheDocument();
    expect(within(band).queryByLabelText('12,430.00 ₼')).not.toBeInTheDocument();
    azn.resolve(
      jsonResponse(
        200,
        boardView({
          currency: 'AZN',
          netWorth: {
            totalMinor: 2113100,
            banksMinor: 714000,
            cryptoMinor: 1399100,
            changeMonthMinor: null,
          },
        }),
      ),
    );
    expect(await within(band).findByLabelText('21,131.00 ₼')).toBeInTheDocument();
  });

  it('shows a rise this month with an up triangle', async () => {
    mockApi(boardRoutes());
    renderBoard();

    const band = await findBand();
    const change = within(band).getByText(/this month/);
    expect(within(change).getByText('▲')).toBeInTheDocument();
    expect(within(change).queryByText('▼')).not.toBeInTheDocument();
    expect(within(change).getByLabelText('$372.00')).toBeInTheDocument();
    expect(within(change).getByText('Up')).toBeInTheDocument();
  });

  it('shows a fall this month with a down triangle and no minus sign', async () => {
    const board = boardView();
    mockApi(
      boardRoutes({
        [URLS.boardUsd]: jsonResponse(200, {
          ...board,
          netWorth: { ...board.netWorth, changeMonthMinor: -12000 },
        }),
      }),
    );
    renderBoard();

    const band = await findBand();
    const change = within(band).getByText(/this month/);
    expect(within(change).getByText('▼')).toBeInTheDocument();
    expect(within(change).queryByText('▲')).not.toBeInTheDocument();
    expect(within(change).getByLabelText('$120.00')).toBeInTheDocument();
    expect(within(change).getByText('Down')).toBeInTheDocument();
  });

  it('hides the change when there is no snapshot from last month', async () => {
    const board = boardView();
    mockApi(
      boardRoutes({
        [URLS.boardUsd]: jsonResponse(200, {
          ...board,
          netWorth: { ...board.netWorth, changeMonthMinor: null },
        }),
      }),
    );
    renderBoard();

    const band = await findBand();
    expect(within(band).queryByText(/this month/)).not.toBeInTheDocument();
    expect(within(band).queryByText('▲')).not.toBeInTheDocument();
    expect(within(band).queryByText('▼')).not.toBeInTheDocument();
  });
});

describe('BoardPage loading and errors', () => {
  it('shows a quiet skeleton with the page marked busy while the board loads', async () => {
    const board = deferred();
    mockApi(boardRoutes({ [URLS.boardUsd]: () => board.promise }));
    const { container } = renderBoard();

    expect(screen.getByRole('heading', { level: 1, name: 'Board' })).toBeInTheDocument();
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByRole('region', { name: 'Net worth' })).not.toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();

    board.resolve(jsonResponse(200, boardView()));

    expect(await findBand()).toBeInTheDocument();
    await waitFor(() => expect(container.querySelector('[aria-busy="true"]')).toBeNull());
  });

  it('says the exchange rates are missing and loads the board on Try again', async () => {
    const user = userEvent.setup();
    let calls = 0;
    mockApi(
      boardRoutes({
        [URLS.boardUsd]: () =>
          ++calls === 1
            ? jsonResponse(503, { error: 'rates_missing' })
            : jsonResponse(200, boardView()),
      }),
    );
    renderBoard();

    expect(
      await screen.findByText("Exchange rates aren't loaded yet. Try again in a minute."),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await findBand()).toBeInTheDocument();
    expect(screen.queryByText(/Exchange rates/)).not.toBeInTheDocument();
  });

  it('says the board could not be loaded for any other failure', async () => {
    mockApi(boardRoutes({ [URLS.boardUsd]: jsonResponse(500, { error: 'internal' }) }));
    renderBoard();

    expect(await screen.findByText("Couldn't load the board.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
    expect(screen.getByRole('heading', { level: 1, name: 'Board' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Net worth' })).not.toBeInTheDocument();
  });

  it('says the board could not be loaded when the network is down', async () => {
    mockApi(boardRoutes({ [URLS.boardUsd]: new TypeError('Failed to fetch') }));
    renderBoard();

    expect(await screen.findByText("Couldn't load the board.")).toBeInTheDocument();
  });
});

describe('BoardPage coming up', () => {
  it("lists only next month's bills, one line each", async () => {
    mockApi(boardRoutes());
    renderBoard();

    const list = await screen.findByRole('list', { name: 'Coming up' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(1);
    expect(within(items[0]!).getByText('Jan 1')).toBeInTheDocument();
    expect(within(items[0]!).getByText('Claude')).toBeInTheDocument();
    expect(within(items[0]!).getByText('$100.00')).toBeInTheDocument();
  });

  it('is hidden when nothing is due next month', async () => {
    const board = boardView();
    mockApi(
      boardRoutes({
        [URLS.boardUsd]: jsonResponse(200, {
          ...board,
          comingUp: board.comingUp.filter((item) => item.dueDate.startsWith('2026-12')),
        }),
      }),
    );
    renderBoard();

    await findBand();
    expect(screen.queryByRole('list', { name: 'Coming up' })).not.toBeInTheDocument();
    expect(screen.queryByText('Coming up')).not.toBeInTheDocument();
  });
});

describe('BoardPage limits', () => {
  it('draws a woven bar per limit, labelled with spent and limit in its own currency', async () => {
    mockApi(boardRoutes());
    renderBoard();

    const groceries = await screen.findByRole('progressbar', {
      name: 'Groceries 420.00 / 500.00 ₼',
    });
    expect(groceries).toHaveAttribute('data-state', 'warn');
    expect(groceries).toHaveAttribute('aria-valuenow', '84');
    expect(
      screen.getByRole('progressbar', { name: 'Eating out $50.00 / $200.00' }),
    ).toHaveAttribute('data-state', 'ok');
    const limits = screen.getByRole('region', { name: 'Limits' });
    expect(within(limits).getByText('420.00 / 500.00 ₼')).toBeInTheDocument();
  });

  it('shows the spent amount in pomegranate when a limit is over', async () => {
    const board = boardView();
    mockApi(
      boardRoutes({
        [URLS.boardUsd]: jsonResponse(200, {
          ...board,
          limits: [
            {
              ...board.limits[0]!,
              spentMinor: 61000,
              remainingMinor: -11000,
              ratio: 1.22,
              state: 'over',
            },
          ],
        }),
      }),
    );
    renderBoard();

    const limits = await findLimits();
    expect(within(limits).getByText('610.00 / 500.00 ₼')).toHaveClass('text-pomegranate');
  });

  it('shows what is left to spend until the last day of the month', async () => {
    mockApi(boardRoutes());
    renderBoard();

    const limits = await findLimits();
    expect(within(limits).getByText('Left to spend until Dec 31')).toBeInTheDocument();
    const amount = within(limits).getByLabelText('$376.00');
    expect(amount).not.toHaveClass('text-pomegranate');
  });

  it('turns left to spend pomegranate when it is negative', async () => {
    mockApi(
      boardRoutes({ [URLS.boardUsd]: jsonResponse(200, boardView({ leftToSpendMinor: -1200 })) }),
    );
    renderBoard();

    const limits = await findLimits();
    expect(within(limits).getByLabelText('-$12.00')).toHaveClass('text-pomegranate');
  });

  it('rolls left to spend into AZN after the switch', async () => {
    const user = userEvent.setup();
    mockApi(boardRoutes());
    renderBoard();
    await findBand();

    await user.click(screen.getByRole('button', { name: 'AZN' }));

    const limits = screen.getByRole('region', { name: 'Limits' });
    expect(await within(limits).findByLabelText('639.20 ₼')).toBeInTheDocument();
  });

  it('says how to set a limit and drops left to spend when there are no limits', async () => {
    mockApi(
      boardRoutes({
        [URLS.boardUsd]: jsonResponse(200, boardView({ limits: [], leftToSpendMinor: 0 })),
      }),
    );
    renderBoard();

    const limits = await findLimits();
    expect(within(limits).getByText('No limits set. Add one in Settings.')).toBeInTheDocument();
    expect(within(limits).queryByRole('progressbar')).not.toBeInTheDocument();
    expect(within(limits).queryByText(/Left to spend/)).not.toBeInTheDocument();
  });
});
