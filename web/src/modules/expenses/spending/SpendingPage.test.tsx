import { monthsBack, type NetworthPoint, type SpendingView } from '@board/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MotionConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CurrencySwitch } from '../../../components/CurrencySwitch';
import { ToastProvider } from '../../../components/Toast';
import { CurrencyProvider } from '../../../lib/currency';
import { createQueryClient } from '../../../lib/queryClient';
import { jsonResponse, mockApi, type Route } from '../../../test-utils';
import { SpendingPage } from './SpendingPage';

// "Now" is Tuesday 2026-12-08, 13:00 in Baku.
const NOW = new Date('2026-12-08T09:00:00Z');
const MONTHS = monthsBack('2026-12', 12);

/** Twelve months, oldest first, with spending only in November and December. */
function spendingView(): SpendingView {
  const series = (nov: number, dec: number) => [...Array(10).fill(0), nov, dec];
  return {
    months: MONTHS,
    categories: [
      { categoryId: 'c-groceries', name: 'Groceries', totals: series(30000, 38000) },
      { categoryId: 'c-rent', name: 'Rent', totals: series(40000, 40000) },
      { categoryId: 'c-transport', name: 'Transport', totals: series(0, 15000) },
      { categoryId: 'c-eating', name: 'Eating out', totals: series(5000, 7000) },
    ],
    totals: series(75000, 100000),
  };
}

const POINTS: NetworthPoint[] = [
  { date: '2026-10-01', totalMinor: 1000000 },
  { date: '2026-11-01', totalMinor: 1100000 },
  { date: '2026-12-01', totalMinor: 1243000 },
];

const SPENDING_USD = 'GET /api/expenses/spending?currency=USD&months=12';
const SPENDING_AZN = 'GET /api/expenses/spending?currency=AZN&months=12';
const NETWORTH_USD = 'GET /api/money/networth?currency=USD&days=365';
const NETWORTH_AZN = 'GET /api/money/networth?currency=AZN&days=365';

function routes(overrides: Record<string, Route> = {}) {
  return {
    [SPENDING_USD]: jsonResponse(200, spendingView()),
    [SPENDING_AZN]: jsonResponse(200, spendingView()),
    [NETWORTH_USD]: jsonResponse(200, POINTS),
    [NETWORTH_AZN]: jsonResponse(200, POINTS),
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function renderSpending() {
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retry: false } });
  return render(
    <QueryClientProvider client={client}>
      <CurrencyProvider>
        <MotionConfig reducedMotion="user">
          <ToastProvider>
            <CurrencySwitch />
            <SpendingPage />
          </ToastProvider>
        </MotionConfig>
      </CurrencyProvider>
    </QueryClientProvider>,
  );
}

/** The loaded breakdown section (the loading placeholder is a different element with the same name). */
async function findCategories() {
  await screen.findByRole('combobox', { name: 'Month' });
  return screen.getByRole('region', { name: 'By category' });
}

/** The rows of the breakdown, as "name amount share". */
function breakdownRows(section: HTMLElement) {
  return within(within(section).getByRole('list', { name: 'Spending by category' }))
    .getAllByRole('listitem')
    .map((row) => row.textContent);
}

describe('SpendingPage: by category', () => {
  it('lists the current month by category, largest first, with amount and share', async () => {
    mockApi(routes());
    renderSpending();

    const section = await findCategories();
    await within(section).findByRole('list', { name: 'Spending by category' });
    expect(breakdownRows(section)).toEqual([
      'Rent$400.0040%',
      'Groceries$380.0038%',
      'Transport$150.0015%',
      'Eating out$70.007%',
    ]);
    expect(within(section).getByText('$1,000.00')).toBeInTheDocument();
    expect(within(section).getByRole('combobox', { name: 'Month' })).toHaveDisplayValue(
      'December 2026',
    );
  });

  it('draws plain bars, not progress bars', async () => {
    mockApi(routes());
    renderSpending();

    const section = await findCategories();
    await within(section).findByRole('list', { name: 'Spending by category' });
    expect(within(section).queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('lists the months from newest to oldest and shows the one picked', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    renderSpending();
    const section = await findCategories();
    const picker = await within(section).findByRole('combobox', { name: 'Month' });

    const options = within(picker).getAllByRole('option');
    expect(options).toHaveLength(12);
    expect(options[0]).toHaveTextContent('December 2026');
    expect(options[1]).toHaveTextContent('November 2026');
    expect(options[11]).toHaveTextContent('January 2026');

    await user.selectOptions(picker, 'November 2026');

    expect(breakdownRows(section)).toEqual([
      'Rent$400.0053%',
      'Groceries$300.0040%',
      'Eating out$50.007%',
    ]);
    expect(within(section).getByText('$750.00')).toBeInTheDocument();
  });

  it('says there is no spending in a month without any', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    renderSpending();
    const section = await findCategories();
    const picker = await within(section).findByRole('combobox', { name: 'Month' });

    await user.selectOptions(picker, 'October 2026');

    expect(within(section).getByText('No spending this month yet.')).toBeInTheDocument();
    expect(within(section).queryByRole('list', { name: 'Spending by category' })).toBeNull();
  });

  it('says so when the whole year has no spending', async () => {
    const empty: SpendingView = { months: MONTHS, categories: [], totals: Array(12).fill(0) };
    mockApi(routes({ [SPENDING_USD]: jsonResponse(200, empty) }));
    renderSpending();

    const section = await findCategories();
    expect(await within(section).findByText('No spending this month yet.')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /Spending by month/ })).not.toBeInTheDocument();
    expect(screen.getByText('No spending in these months yet.')).toBeInTheDocument();
  });

  it('shows less than one percent as under 1%', async () => {
    const tiny: SpendingView = {
      months: ['2026-12'],
      categories: [
        { categoryId: 'a', name: 'Rent', totals: [100000] },
        { categoryId: 'b', name: 'Sweets', totals: [10] },
      ],
      totals: [100010],
    };
    mockApi(routes({ [SPENDING_USD]: jsonResponse(200, tiny) }));
    renderSpending();

    const section = await findCategories();
    await within(section).findByRole('list', { name: 'Spending by category' });
    expect(breakdownRows(section)[1]).toBe('Sweets$0.10<1%');
  });

  it('switches to AZN with the top switch and asks for AZN', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(routes());
    renderSpending();
    const section = await findCategories();
    await within(section).findByRole('list', { name: 'Spending by category' });

    await user.click(screen.getByRole('button', { name: 'AZN' }));

    await waitFor(() => expect(breakdownRows(section)[0]).toBe('Rent400.00 ₼40%'));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/expenses/spending?currency=AZN&months=12',
      expect.anything(),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/money/networth?currency=AZN&days=365',
      expect.anything(),
    );
  });

  it('keeps the month chosen when the currency changes', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    renderSpending();
    const section = await findCategories();
    await user.selectOptions(
      await within(section).findByRole('combobox', { name: 'Month' }),
      'November 2026',
    );

    await user.click(screen.getByRole('button', { name: 'AZN' }));

    await waitFor(() => expect(breakdownRows(section)[0]).toBe('Rent400.00 ₼53%'));
    expect(within(section).getByRole('combobox', { name: 'Month' })).toHaveDisplayValue(
      'November 2026',
    );
  });
});

describe('SpendingPage: months', () => {
  async function findMonths() {
    await screen.findByRole('img', { name: /Spending by month/ });
    return screen.getByRole('region', { name: 'Month by month' });
  }

  it('shows six months by default, as a stacked chart with a title and a hidden table', async () => {
    mockApi(routes());
    renderSpending();

    const section = await findMonths();
    const chart = within(section).getByRole('img', {
      name: 'Spending by month, last 6 months, stacked by category',
    });
    expect(chart.querySelector('title')).toHaveTextContent(
      'Spending by month, last 6 months, stacked by category',
    );
    const table = within(section).getByRole('table', { name: 'Spending by month and category' });
    // A table ignores overflow clipping, so the hidden class goes on a wrapper that can clip it.
    expect(table.parentElement).toHaveClass('sr-only');
    expect(table).not.toHaveClass('sr-only');
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(7);
    expect(
      within(rows[0])
        .getAllByRole('columnheader')
        .map((c) => c.textContent),
    ).toEqual(['Month', 'Rent', 'Groceries', 'Transport', 'Eating out', 'Total']);
    expect(
      within(rows[6])
        .getAllByRole('cell')
        .map((c) => c.textContent),
    ).toEqual(['$400.00', '$380.00', '$150.00', '$70.00', '$1,000.00']);
    expect(within(rows[6]).getByRole('rowheader')).toHaveTextContent('December 2026');
    expect(within(rows[1]).getByRole('rowheader')).toHaveTextContent('July 2026');
  });

  it('names the categories in a legend in the same order as the stack', async () => {
    mockApi(routes());
    renderSpending();

    const section = await findMonths();
    const legend = within(section).getByRole('list', { name: 'Categories' });
    expect(
      within(legend)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Rent', 'Groceries', 'Transport', 'Eating out']);
  });

  it('is a radio group that switches between 6 and 12 months', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    renderSpending();
    const section = await findMonths();

    const group = within(section).getByRole('radiogroup', { name: 'Months shown' });
    const six = within(group).getByRole('radio', { name: '6 months' });
    const twelve = within(group).getByRole('radio', { name: '12 months' });
    expect(six).toBeChecked();
    expect(twelve).not.toBeChecked();

    await user.click(twelve);

    expect(twelve).toBeChecked();
    const chart = within(section).getByRole('img');
    expect(chart).toHaveAccessibleName('Spending by month, last 12 months, stacked by category');
    expect(within(section).getAllByRole('row')).toHaveLength(13);
  });

  it('switches with the arrow keys', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    renderSpending();
    const section = await findMonths();
    const six = within(section).getByRole('radio', { name: '6 months' });

    await user.click(six);
    await user.keyboard('{ArrowRight}');

    expect(within(section).getByRole('radio', { name: '12 months' })).toBeChecked();
    expect(within(section).getByRole('radio', { name: '12 months' })).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(six).toBeChecked();
  });

  it('keeps the months shown when the currency changes', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    renderSpending();
    const section = await findMonths();
    await user.click(within(section).getByRole('radio', { name: '12 months' }));

    await user.click(screen.getByRole('button', { name: 'AZN' }));

    await waitFor(() =>
      expect(
        within(section)
          .getAllByRole('cell')
          .some((c) => c.textContent === '400.00 ₼'),
      ).toBe(true),
    );
    expect(within(section).getByRole('radio', { name: '12 months' })).toBeChecked();
  });

  it('folds categories beyond the palette into Other in the chart, not in the breakdown', async () => {
    const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const many: SpendingView = {
      months: MONTHS,
      categories: names.map((name, index) => ({
        categoryId: name,
        name,
        totals: [...Array(11).fill(0), (names.length - index) * 1000],
      })),
      totals: [...Array(11).fill(0), 36000],
    };
    mockApi(routes({ [SPENDING_USD]: jsonResponse(200, many) }));
    renderSpending();

    const section = await findMonths();
    const legend = within(section).getByRole('list', { name: 'Categories' });
    expect(
      within(legend)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'Other']);
    const table = within(section).getByRole('table');
    const last = within(table).getAllByRole('row').at(-1)!;
    expect(
      within(last)
        .getAllByRole('cell')
        .map((c) => c.textContent),
    ).toEqual(['$80.00', '$70.00', '$60.00', '$50.00', '$40.00', '$30.00', '$30.00', '$360.00']);
    const by = screen.getByRole('region', { name: 'By category' });
    expect(breakdownRows(by)).toHaveLength(8);
    expect(within(by).queryByText('Other')).not.toBeInTheDocument();
  });

  it('leaves a category out of the legend in the months shown when it has no spending there', async () => {
    const user = userEvent.setup();
    const view = spendingView();
    const withOldGifts: SpendingView = {
      ...view,
      // Gifts were bought in February only, so they belong to the 12 months but not the last 6.
      categories: [
        ...view.categories,
        { categoryId: 'c-gifts', name: 'Gifts', totals: [0, 9000, ...Array(10).fill(0)] },
      ],
    };
    mockApi(routes({ [SPENDING_USD]: jsonResponse(200, withOldGifts) }));
    renderSpending();
    const section = await findMonths();
    const legend = () =>
      within(within(section).getByRole('list', { name: 'Categories' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent);

    expect(legend()).toEqual(['Rent', 'Groceries', 'Transport', 'Eating out']);

    await user.click(within(section).getByRole('radio', { name: '12 months' }));

    expect(legend()).toEqual(['Rent', 'Groceries', 'Transport', 'Eating out', 'Gifts']);
  });

  it('gives each category the same colour in the 6 and 12 month views', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    renderSpending();
    const section = await findMonths();
    const swatches = () =>
      within(within(section).getByRole('list', { name: 'Categories' }))
        .getAllByRole('listitem')
        .map((item) => item.querySelector('[data-swatch]')?.getAttribute('fill'));
    const six = swatches();

    await user.click(within(section).getByRole('radio', { name: '12 months' }));

    expect(swatches()).toEqual(six);
    expect(new Set(six).size).toBe(4);
  });
});

describe('SpendingPage: net worth', () => {
  async function findNetWorth() {
    return screen.findByRole('region', { name: 'Net worth' });
  }

  it('draws the line with a title and a hidden table of every day', async () => {
    mockApi(routes());
    renderSpending();

    const section = await findNetWorth();
    const chart = await within(section).findByRole('img', {
      name: 'Net worth, last 365 days, from $10,000.00 on Oct 1, 2026 to $12,430.00 on Dec 1, 2026',
    });
    expect(chart.querySelector('title')).toBeInTheDocument();
    expect(chart.querySelector('path[data-line]')?.getAttribute('d')).toMatch(
      /^M\d+,\d+( L\d+,\d+)+$/,
    );
    const table = within(section).getByRole('table', { name: 'Net worth by day' });
    // A table ignores overflow clipping, so the hidden class goes on a wrapper that can clip it.
    expect(table.parentElement).toHaveClass('sr-only');
    expect(table).not.toHaveClass('sr-only');
    expect(
      within(table)
        .getAllByRole('row')
        .slice(1)
        .map((row) => row.textContent),
    ).toEqual(['Oct 1, 2026$10,000.00', 'Nov 1, 2026$11,000.00', 'Dec 1, 2026$12,430.00']);
  });

  it('draws a line only, because an area would imply a zero baseline the axis does not have', async () => {
    mockApi(routes());
    renderSpending();

    const section = await findNetWorth();
    const chart = await within(section).findByRole('img', { name: /^Net worth, last 365 days/ });
    expect(chart.querySelectorAll('path')).toHaveLength(1);
  });

  it('labels the latest value and the range', async () => {
    mockApi(routes());
    renderSpending();

    const section = await findNetWorth();
    const chart = await within(section).findByRole('img');
    const labels = [...chart.querySelectorAll('text')].map((label) => label.textContent);
    expect(labels).toContain('$12,430.00');
    expect(labels).toContain('$10,000.00');
    expect(labels).toContain('Oct 1, 2026');
    expect(labels).toContain('Dec 1, 2026');
  });

  it('shows amounts in AZN after the switch', async () => {
    const user = userEvent.setup();
    mockApi(
      routes({
        [NETWORTH_AZN]: jsonResponse(200, [
          { date: '2026-12-01', totalMinor: 100 },
          { date: '2026-12-02', totalMinor: 200 },
        ]),
      }),
    );
    renderSpending();
    const section = await findNetWorth();
    await within(section).findByRole('img');

    await user.click(screen.getByRole('button', { name: 'AZN' }));

    expect(
      await within(section).findByRole('img', {
        name: /from 1.00 ₼ on Dec 1, 2026 to 2.00 ₼ on Dec 2, 2026/,
      }),
    ).toBeInTheDocument();
  });

  it.each([
    ['no points', []],
    ['a single point', [{ date: '2026-12-01', totalMinor: 1243000 }]],
  ])('shows when the history starts instead of a line for %s', async (_label, points) => {
    mockApi(routes({ [NETWORTH_USD]: jsonResponse(200, points) }));
    renderSpending();

    const section = await findNetWorth();
    expect(
      await within(section).findByText('Net worth history starts after the first full day.'),
    ).toBeInTheDocument();
    expect(within(section).queryByRole('img')).not.toBeInTheDocument();
    expect(within(section).queryByRole('table')).not.toBeInTheDocument();
  });

  it('keeps a flat history on screen as a line', async () => {
    mockApi(
      routes({
        [NETWORTH_USD]: jsonResponse(200, [
          { date: '2026-12-01', totalMinor: 500000 },
          { date: '2026-12-02', totalMinor: 500000 },
        ]),
      }),
    );
    renderSpending();

    const section = await findNetWorth();
    const chart = await within(section).findByRole('img');
    expect(chart.querySelector('path[data-line]')).toBeInTheDocument();
  });
});

describe('SpendingPage: loading and errors', () => {
  it('is busy with quiet placeholders while the report loads', async () => {
    let resolve!: (response: Response) => void;
    const pending = new Promise<Response>((done) => (resolve = done));
    mockApi(routes({ [SPENDING_USD]: () => pending }));
    renderSpending();

    const section = await screen.findByRole('region', { name: 'By category' });
    expect(section).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('region', { name: 'Month by month' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
    expect(within(section).queryByRole('combobox')).not.toBeInTheDocument();

    resolve(jsonResponse(200, spendingView()));
    expect(await screen.findByRole('combobox', { name: 'Month' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'By category' })).not.toHaveAttribute('aria-busy');
  });

  it('says what failed and loads again after Try again, while net worth still shows', async () => {
    const user = userEvent.setup();
    mockApi(routes({ [SPENDING_USD]: jsonResponse(500, { error: 'internal' }) }));
    renderSpending();

    expect(await screen.findByText('Couldn’t load spending.')).toBeInTheDocument();
    expect(await screen.findByRole('img', { name: /Net worth/ })).toBeInTheDocument();

    mockApi(routes());
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('combobox', { name: 'Month' })).toBeInTheDocument();
    expect(screen.queryByText('Couldn’t load spending.')).not.toBeInTheDocument();
  });

  it('asks the owner to wait when exchange rates are missing', async () => {
    mockApi(
      routes({
        [SPENDING_USD]: jsonResponse(503, { error: 'rates_missing' }),
        [NETWORTH_USD]: jsonResponse(503, { error: 'rates_missing' }),
      }),
    );
    renderSpending();

    expect(
      await screen.findAllByText('Exchange rates aren’t loaded yet. Try again in a minute.'),
    ).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(2);
  });

  it('shows a net worth error of its own and retries only that', async () => {
    const user = userEvent.setup();
    mockApi(routes({ [NETWORTH_USD]: jsonResponse(500, { error: 'internal' }) }));
    renderSpending();

    const section = await screen.findByRole('region', { name: 'Net worth' });
    expect(
      await within(section).findByText('Couldn’t load net worth history.'),
    ).toBeInTheDocument();
    expect(await screen.findByRole('combobox', { name: 'Month' })).toBeInTheDocument();
    const second = mockApi(routes());
    await user.click(within(section).getByRole('button', { name: 'Try again' }));

    expect(await within(section).findByRole('img')).toBeInTheDocument();
    expect(second.mock.calls.map(([url]) => String(url))).toEqual([
      '/api/money/networth?currency=USD&days=365',
    ]);
  });

  it('reports a network failure like any other load failure', async () => {
    mockApi(routes({ [SPENDING_USD]: new Error('offline') }));
    renderSpending();

    expect(await screen.findByText('Couldn’t load spending.')).toBeInTheDocument();
  });
});
