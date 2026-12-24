import type { AnalyticsCategory, AnalyticsView } from '@magnetary/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MotionConfig } from 'motion/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../../components/Toast';
import { CurrencyProvider, useCurrency } from '../../../lib/currency';
import { createQueryClient } from '../../../lib/queryClient';
import { deferred, jsonResponse, mockApi, requestsTo, type Route } from '../../../test-utils';
import { NOW } from '../monthFixtures';
import { AnalyticsPage } from '../AnalyticsPage';
import { analyticsUrl, analyticsView, emptyAnalyticsView } from './analyticsFixtures';

// The Analytics tab through the Expenses page. "Now" is Tuesday 2026-12-08, 13:00 in Baku.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function UseAzn() {
  const { setCurrency } = useCurrency();
  return (
    <button type="button" onClick={() => setCurrency('AZN')}>
      Show in AZN
    </button>
  );
}

function renderAnalytics(entry = '/expenses/analytics', routes: Record<string, Route> = {}) {
  const fetchMock = mockApi({ [analyticsUrl('2026-12')]: jsonResponse(200, analyticsView()), ...routes });
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retry: false } });
  const router = createMemoryRouter(
    [
      {
        path: '/expenses/analytics',
        element: (
          <QueryClientProvider client={client}>
            <CurrencyProvider>
              <MotionConfig reducedMotion="user">
                <ToastProvider>
                  <UseAzn />
                  <AnalyticsPage />
                </ToastProvider>
              </MotionConfig>
            </CurrencyProvider>
          </QueryClientProvider>
        ),
      },
    ],
    { initialEntries: [entry] },
  );
  const { container } = render(<RouterProvider router={router} />);
  return { router, fetchMock, container };
}

/** A chart tile once it has loaded: while it loads, a plain tile of the same name stands in. */
async function loaded(name: string) {
  await waitFor(() => {
    expect(screen.getByRole('region', { name })).not.toHaveAttribute('aria-busy');
  });
  return screen.getByRole('region', { name });
}

/** The month between the step buttons. */
const switcher = () => screen.getByRole('button', { name: 'Previous month' }).parentElement!;

const pace = () => loaded('Spent so far');
const donut = () => loaded('Where it went');
const sixMonths = () => loaded('Last six months');
const dayByDay = () => loaded('Day by day');
const billsSplit = () => loaded('Bills against everyday spending');
const income = () => loaded('Income against spending');
const biggest = (name = 'Biggest this month') => loaded(name);

/** The text of each cell of a row-less list: `th` and `td` in the order they appear. */
const cellsOf = (row: HTMLElement) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent);

/** A past November: $5,475.00 against $4,200.00 for the whole of October. */
const NOVEMBER = analyticsView({
  month: '2026-11',
  state: 'past',
  asOf: '2026-11-30',
  pace: {
    spentMinor: 547500,
    thisMonth: Array.from({ length: 30 }, (_, i) => (i + 1) * 18250),
    lastMonth: Array.from({ length: 31 }, (_, i) => (i + 1) * 13548),
    comparedTo: '2026-10-31',
    lastMonthToDateMinor: 420000,
    projectedMinor: null,
  },
  categories: [{ categoryId: 'cat-groceries', name: 'Groceries', spentMinor: 547500, over: false }],
  months: [
    { month: '2026-06', spentMinor: 280000 },
    { month: '2026-07', spentMinor: 310000 },
    { month: '2026-08', spentMinor: 290000 },
    { month: '2026-09', spentMinor: 330000 },
    { month: '2026-10', spentMinor: 420000 },
    { month: '2026-11', spentMinor: 547500 },
  ],
  income: [
    { month: '2026-09', incomeMinor: 600000, spentMinor: 330000 },
    { month: '2026-10', incomeMinor: 700000, spentMinor: 420000 },
    { month: '2026-11', incomeMinor: 800000, spentMinor: 547500 },
  ],
});

describe('AnalyticsTab', () => {
  it('asks for the month and currency on screen and shows the pace, the categories and six months', async () => {
    const { fetchMock } = renderAnalytics();

    expect(await pace()).toBeInTheDocument();
    expect(await donut()).toBeInTheDocument();
    expect(await sixMonths()).toBeInTheDocument();
    expect(requestsTo(fetchMock, analyticsUrl('2026-12'))).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Previous month' })).toBeInTheDocument();
    expect(switcher()).toHaveTextContent('December 2026This month');
  });

  it('follows the month switcher and the currency', async () => {
    const user = userEvent.setup();
    const { router, fetchMock } = renderAnalytics('/expenses/analytics', {
      [analyticsUrl('2026-11')]: jsonResponse(200, NOVEMBER),
      [analyticsUrl('2026-12', 'AZN')]: jsonResponse(200, analyticsView({ currency: 'AZN' })),
    });
    await pace();

    await user.click(screen.getByRole('button', { name: 'Previous month' }));

    expect(await loaded('Spent in November')).toBeInTheDocument();
    expect(router.state.location.search).toBe('?month=2026-11');
    expect(switcher()).toHaveTextContent('November 2026Last month');
    expect(requestsTo(fetchMock, analyticsUrl('2026-11'))).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Next month' }));

    expect(await pace()).toBeInTheDocument();
    expect(router.state.location.search).toBe('');

    await user.click(screen.getByRole('button', { name: 'Show in AZN' }));

    await waitFor(() => expect(requestsTo(fetchMock, analyticsUrl('2026-12', 'AZN'))).toHaveLength(1));
    expect(await screen.findByLabelText('1,284.00 ₼')).toBeInTheDocument();
  });

  it('says a future month hasn’t started and asks for nothing', async () => {
    const { fetchMock } = renderAnalytics('/expenses/analytics?month=2027-01');

    expect(await screen.findByText('January 2027 hasn’t started yet.')).toBeInTheDocument();
    expect(switcher()).toHaveTextContent('January 2027Next month');
    expect(screen.queryByRole('region', { name: 'Spent so far' })).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.filter(([input]) => String(input).includes('/analytics'))).toHaveLength(0);
  });

  it('shows the rates message for rates_missing and Couldn’t load analytics. otherwise, with Try again', async () => {
    const user = userEvent.setup();
    let answer: () => Response = () => jsonResponse(503, { error: 'rates_missing' });
    renderAnalytics('/expenses/analytics', { [analyticsUrl('2026-12')]: () => answer() });

    expect(await screen.findByText('Exchange rates aren’t loaded yet. Try again in a minute.')).toBeInTheDocument();

    answer = () => jsonResponse(500, { error: 'internal' });
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Couldn’t load analytics.')).toBeInTheDocument();

    answer = () => jsonResponse(200, analyticsView());
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await pace()).toBeInTheDocument();
    expect(screen.queryByText('Couldn’t load analytics.')).not.toBeInTheDocument();
  });

  it('never shows another month’s charts while the next one loads', async () => {
    const user = userEvent.setup();
    const november = deferred();
    renderAnalytics('/expenses/analytics', { [analyticsUrl('2026-11')]: () => november.promise });
    await pace();

    await user.click(screen.getByRole('button', { name: 'Previous month' }));

    expect(switcher()).toHaveTextContent('November 2026');
    expect(screen.queryByLabelText('$1,284.00')).not.toBeInTheDocument();
    expect(screen.queryByText('Groceries')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    for (const region of screen.getAllByRole('region')) expect(region).toHaveAttribute('aria-busy', 'true');

    november.resolve(jsonResponse(200, NOVEMBER));

    expect(await screen.findByLabelText('$5,475.00')).toBeInTheDocument();
  });

  it('keeps this month’s charts, in the old currency, while the other currency loads', async () => {
    const user = userEvent.setup();
    const azn = deferred();
    renderAnalytics('/expenses/analytics', { [analyticsUrl('2026-12', 'AZN')]: () => azn.promise });
    await pace();

    await user.click(screen.getByRole('button', { name: 'Show in AZN' }));

    expect(screen.getByLabelText('$1,284.00')).toBeInTheDocument();

    azn.resolve(jsonResponse(200, analyticsView({ currency: 'AZN' })));

    expect(await screen.findByLabelText('1,284.00 ₼')).toBeInTheDocument();
  });

  describe('spending pace', () => {
    it('shows spent so far, the comparison, the projection and a table of daily totals', async () => {
      renderAnalytics();
      const tile = await pace();

      expect(tile).toHaveClass('bg-teal');
      expect(within(tile).getByLabelText('$1,284.00')).toHaveClass('text-[40px]', 'font-extrabold');
      const pill = within(tile).getByText('12% less than by Nov 8');
      expect(pill).toHaveClass('bg-mint', 'text-teal');
      expect(tile).toHaveTextContent('At this pace, about $3,620.00 by Dec 31.');
      const legend = within(tile).getByRole('list', { name: 'Legend' });
      expect(
        within(legend)
          .getAllByRole('listitem')
          .map((item) => item.textContent),
      ).toEqual(['December', 'November']);

      const table = within(tile).getByRole('table', { name: 'Spending pace, December 2026' });
      expect(
        within(table)
          .getAllByRole('columnheader')
          .map((cell) => cell.textContent),
      ).toEqual(['Day', 'December', 'November']);
      const rows = within(table).getAllByRole('row');
      expect(rows).toHaveLength(1 + 31);
      const cells = (row: HTMLElement) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent);
      expect(cells(rows[8]!)).toEqual(['8', '$1,284.00', '$1,460.00']);
      expect(cells(rows[9]!)).toEqual(['9', '—', '$1,642.50']);
      expect(cells(rows[31]!)).toEqual(['31', '—', '—']);
    });

    it('draws the lines: this month solid butter with a dot, last month dashed mint, a dotted projection', async () => {
      renderAnalytics();
      const tile = await pace();

      const svg = tile.querySelector('svg[data-pace]')!;
      // Days with spending are links, so the chart is not hidden from assistive technology.
      expect(svg).not.toHaveAttribute('aria-hidden');
      const [last, current, projection] = [...svg.querySelectorAll('polyline')];
      expect(last).toHaveClass('stroke-mint');
      expect(last).toHaveAttribute('stroke-dasharray');
      expect(current).toHaveClass('stroke-butter');
      expect(current).not.toHaveAttribute('stroke-dasharray');
      expect(projection).toHaveClass('stroke-butter/55');
      expect(projection).toHaveAttribute('stroke-dasharray');
      expect(svg.querySelectorAll('circle')).toHaveLength(1);
    });

    it('links each day with spending to that day’s expenses in a new tab, and no other day', async () => {
      renderAnalytics();
      const tile = await pace();

      // The fixture's running total rises on days 2, 4, 6, 7 and 8; it stands still on days 1, 3 and 5.
      const links = [...tile.querySelectorAll<HTMLAnchorElement>('svg[data-pace] a')];
      expect(links.map((link) => link.getAttribute('href'))).toEqual(
        [2, 4, 6, 7, 8].map((day) => `/expenses?month=2026-12&day=2026-12-0${day}`),
      );
      expect(links.map((link) => link.getAttribute('aria-label'))).toEqual(
        [2, 4, 6, 7, 8].map((day) => `Open spending on Dec ${day} in a new tab`),
      );
      for (const link of links) {
        expect(link).toHaveAttribute('target', '_blank');
        expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      }
    });

    it('shows a past month’s total with no projection', async () => {
      renderAnalytics('/expenses/analytics?month=2026-11', {
        [analyticsUrl('2026-11')]: jsonResponse(200, NOVEMBER),
      });
      const tile = await loaded('Spent in November');

      expect(within(tile).getByLabelText('$5,475.00')).toBeInTheDocument();
      expect(within(tile).getByText('30% more than by Oct 31')).toBeInTheDocument();
      expect(tile).not.toHaveTextContent('At this pace');
      expect(tile.querySelector('svg[data-pace] polyline:nth-of-type(3)')).toBeNull();
      expect(within(tile).getByRole('table', { name: 'Spending pace, November 2026' })).toBeInTheDocument();
    });

    it('draws no projection line when nothing has been spent yet', async () => {
      renderAnalytics('/expenses/analytics', {
        [analyticsUrl('2026-12')]: jsonResponse(200, emptyAnalyticsView()),
      });
      const tile = await pace();

      expect(tile.querySelectorAll('svg[data-pace] polyline')).toHaveLength(2);
      expect(tile).not.toHaveTextContent('At this pace');
    });

    it('shows no comparison pill when last month had spent nothing by then', async () => {
      const view = analyticsView();
      renderAnalytics('/expenses/analytics', {
        [analyticsUrl('2026-12')]: jsonResponse(200, {
          ...view,
          pace: { ...view.pace, lastMonthToDateMinor: 0 },
        }),
      });
      const tile = await pace();

      expect(tile.querySelector('.bg-mint')).toBeNull();
    });
  });

  describe('where it went', () => {
    const names = async () =>
      within(await screen.findByRole('list', { name: 'Spending by category' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent);

    it('lists categories largest first with their amounts, and flags one over its limit', async () => {
      renderAnalytics();
      const tile = await donut();

      expect(await names()).toEqual([
        'Groceries$540.00',
        'Transport$310.00',
        'Cafes$214.00',
        'Subscriptions$120.00, over',
        'Other$100.00',
      ]);
      expect(within(tile).getByText('$120.00, over')).toHaveClass('text-pomegranate');
      expect(within(tile).getByText('$540.00')).not.toHaveClass('text-pomegranate');
      expect(within(tile).getByText('$1,284.00')).toHaveClass('num');
      const slices = tile.querySelectorAll('svg circle[stroke-dasharray]');
      expect(slices).toHaveLength(5);
    });

    it('opens a category’s expenses for the month in a new tab from its slice and its row', async () => {
      renderAnalytics();
      const tile = await donut();

      const slices = [...tile.querySelectorAll<HTMLAnchorElement>('svg a')];
      expect(slices.map((slice) => slice.getAttribute('href'))).toEqual(
        ['groceries', 'transport', 'cafes', 'subscriptions', 'other'].map(
          (id) => `/expenses?month=2026-12&category=cat-${id}`,
        ),
      );
      // The slice and the legend row of a category both link, under the same name.
      const both = within(tile).getAllByRole('link', {
        name: /^Subscriptions, \$120\.00\. Open its spending in December/,
      });
      expect(both).toHaveLength(2);
      for (const link of both) {
        expect(link).toHaveAttribute('href', '/expenses?month=2026-12&category=cat-subscriptions');
        expect(link).toHaveAttribute('target', '_blank');
        expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      }
      expect(within(tile).getAllByRole('link')).toHaveLength(10);
    });

    it('folds the smallest into Other categories, keeping an over-limit one', async () => {
      const category = (name: string, spentMinor: number, over = false): AnalyticsCategory => ({
        categoryId: `cat-${name}`,
        name,
        spentMinor,
        over,
      });
      const categories = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].map((name, i) =>
        category(`Category ${name}`, 9000 - i * 1000, name === 'h'),
      );
      const view: AnalyticsView = analyticsView({ categories });
      renderAnalytics('/expenses/analytics', { [analyticsUrl('2026-12')]: jsonResponse(200, view) });

      expect(await names()).toEqual([
        'Category a$90.00',
        'Category b$80.00',
        'Category c$70.00',
        'Category d$60.00',
        'Category e$50.00',
        'Category h$20.00, over',
        'Other categories$80.00',
      ]);
      // The folded rest has no single category to filter by, so it is not a link.
      const tile = await donut();
      expect(within(tile).getAllByRole('link')).toHaveLength(2 * 6);
      expect(within(tile).queryByRole('link', { name: /^Other categories/ })).not.toBeInTheDocument();
    });

    it('truncates a 60-character category name', async () => {
      const long = 'A category named with sixty characters, which goes on and on';
      expect(long).toHaveLength(60);
      const view = analyticsView({
        categories: [{ categoryId: 'cat-long', name: long, spentMinor: 128400, over: false }],
      });
      renderAnalytics('/expenses/analytics', { [analyticsUrl('2026-12')]: jsonResponse(200, view) });

      const tile = await donut();

      expect(within(tile).getByText(long)).toHaveClass('truncate');
    });
  });

  describe('last six months', () => {
    it('shows six months with this one so far and its projection, and names the most expensive', async () => {
      renderAnalytics();
      const tile = await sixMonths();

      expect(tile).toHaveClass('bg-mint');
      expect(tile).toHaveTextContent('November was your most expensive month of these six.');
      const chart = tile.querySelector('[data-chart="months"]')!;
      expect(chart.textContent).toBe('3.1kJul2.9kAug3.3kSep4.2kOct5.5kNov1.3kDec');
      expect(chart.querySelectorAll('[data-bar="spent"]')).toHaveLength(6);
      const projected = chart.querySelectorAll('[data-bar="projection"]');
      expect(projected).toHaveLength(1);
      expect(projected[0]).toHaveClass('border-dashed');

      const table = within(tile).getByRole('table', { name: 'Spending in the last six months' });
      expect(
        within(table)
          .getAllByRole('columnheader')
          .map((cell) => cell.textContent),
      ).toEqual(['Month', 'Spent']);
      const rows = within(table).getAllByRole('row');
      expect(rows).toHaveLength(7);
      expect([...rows[6]!.querySelectorAll('th, td')].map((cell) => cell.textContent)).toEqual([
        'December 2026',
        '$1,284.00',
      ]);
    });

    it('opens a month with spending in a new tab, and leaves a month with none alone', async () => {
      const months = analyticsView().months.map((month) =>
        month.month === '2026-08' ? { ...month, spentMinor: 0 } : month,
      );
      renderAnalytics('/expenses/analytics', {
        [analyticsUrl('2026-12')]: jsonResponse(200, analyticsView({ months })),
      });
      const chart = (await sixMonths()).querySelector<HTMLElement>('[data-chart="months"]')!;

      const links = [...chart.querySelectorAll<HTMLAnchorElement>('a')];
      expect(links.map((link) => link.getAttribute('href'))).toEqual(
        ['07', '09', '10', '11', '12'].map((month) => `/expenses?month=2026-${month}`),
      );
      expect(links[0]).toHaveAttribute('aria-label', 'Open spending in July 2026 in a new tab');
      expect(links[0]).toHaveAttribute('target', '_blank');
      expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer');
      expect(chart.querySelectorAll('[aria-hidden="true"]')).toHaveLength(1);
    });

    it('puts this month’s figure just above its filled part, inside the dashed outline, and the others above their bars', async () => {
      renderAnalytics();
      const tile = await sixMonths();

      const outline = tile.querySelector<HTMLElement>('[data-bar="projection"]')!;
      expect(outline.textContent).toBe('1.3k');
      const filled = tile.querySelectorAll<HTMLElement>('[data-bar="spent"]')[5]!;
      const figure = within(outline).getByText('1.3k');
      expect(parseFloat(figure.style.bottom)).toBeCloseTo(parseFloat(filled.style.height) + 4);
      // The five whole months keep theirs above the bar, outside any outline.
      expect(tile.querySelectorAll('[data-bar="projection"] *')).toHaveLength(1);
    });

    it('keeps this month’s figure on one line, and above the outline when little is left to climb', async () => {
      const months = analyticsView().months.map((month) =>
        month.month === '2026-12' ? { ...month, spentMinor: 360000 } : month,
      );
      const view = analyticsView({ months });
      view.pace = { ...view.pace, spentMinor: 360000, projectedMinor: 362000 };
      renderAnalytics('/expenses/analytics', { [analyticsUrl('2026-12')]: jsonResponse(200, view) });
      const tile = await sixMonths();

      const outline = tile.querySelector<HTMLElement>('[data-bar="projection"]')!;
      expect(outline.textContent).toBe('');
      const figure = within(tile.querySelector<HTMLElement>('[data-chart="months"]')!).getByText('3.6k');
      expect(figure).toHaveClass('whitespace-nowrap');
      expect(outline).not.toContainElement(figure);
    });

    it('keeps the figure of a month inside its outline on one line', async () => {
      renderAnalytics();
      const tile = await sixMonths();

      expect(within(tile.querySelector<HTMLElement>('[data-bar="projection"]')!).getByText('1.3k')).toHaveClass(
        'whitespace-nowrap',
      );
    });

    it('draws no projection for a past month', async () => {
      renderAnalytics('/expenses/analytics?month=2026-11', {
        [analyticsUrl('2026-11')]: jsonResponse(200, NOVEMBER),
      });
      const tile = await sixMonths();

      expect(tile.querySelectorAll('[data-bar="spent"]')).toHaveLength(6);
      expect(tile.querySelectorAll('[data-bar="projection"]')).toHaveLength(0);
    });
  });

  describe('day by day', () => {
    const grid = (tile: HTMLElement) => tile.querySelector('[data-chart="calendar"]')!;
    const cells = (tile: HTMLElement) => [...grid(tile).querySelectorAll<HTMLElement>('[data-level]')];

    it('shades each day by spending, outlines today, dashes the days to come and names the costliest weekday', async () => {
      renderAnalytics();
      const tile = await dayByDay();

      expect(tile).toHaveClass('bg-butter');
      expect(tile).toHaveTextContent('Fridays cost you the most, about $187.00 each.');
      // Seven weekday letters, one blank (Dec 1 is a Tuesday), then the 31 days.
      expect(grid(tile).textContent).toBe(`MTWTFSS${Array.from({ length: 31 }, (_, i) => i + 1).join('')}`);
      expect(grid(tile).children).toHaveLength(7 + 1 + 31);
      expect(cells(tile)).toHaveLength(31);
      expect(cells(tile).map((cell) => cell.dataset.level)).toEqual([
        '0',
        '1',
        '0',
        '2',
        '0',
        '4',
        '4',
        '4',
        ...Array(23).fill('future'),
      ]);

      const [empty, faint, , , , , heavy, today, tomorrow] = cells(tile);
      expect(empty).toHaveClass('bg-ink/6', 'text-ink');
      expect(faint).toHaveClass('bg-ink/12');
      expect(cells(tile)[3]).toHaveClass('bg-ink/28', 'text-ink');
      expect(heavy).toHaveClass('bg-ink', 'text-white');
      expect(today).toHaveClass('outline-2', 'outline-ink');
      expect(cells(tile).filter((cell) => cell.classList.contains('outline-2'))).toEqual([today]);
      expect(tomorrow).toHaveClass('border-dashed', 'border-ink/25', 'text-ink/72');
    });

    it('links a day with spending to that day’s expenses in a new tab, and leaves empty and future days alone', async () => {
      renderAnalytics();
      const tile = await dayByDay();

      // Spending on Dec 2, 4, 6, 7 and 8; Dec 1, 3 and 5 are empty; Dec 9 on has not happened yet.
      const links = [...grid(tile).querySelectorAll<HTMLAnchorElement>('a')];
      expect(links.map((link) => link.getAttribute('href'))).toEqual(
        [2, 4, 6, 7, 8].map((day) => `/expenses?month=2026-12&day=2026-12-0${day}`),
      );
      expect(links[0]).toHaveAttribute('aria-label', 'Open spending on Dec 2 in a new tab');
      expect(links[0]).toHaveAttribute('target', '_blank');
      expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer');
      const plain = cells(tile).filter((cell) => cell.tagName !== 'A');
      expect(plain).toHaveLength(31 - 5);
      expect(plain.every((cell) => cell.getAttribute('aria-hidden') === 'true')).toBe(true);
      expect(['0', 'future']).toEqual(expect.arrayContaining([plain[0]!.dataset.level, plain.at(-1)!.dataset.level]));
    });

    it('shades the middle levels ink at 55 % with white numbers', async () => {
      const view = analyticsView();
      renderAnalytics('/expenses/analytics', {
        [analyticsUrl('2026-12')]: jsonResponse(200, {
          ...view,
          calendar: { days: [100, 300, 400], costliest: null },
        }),
      });
      const [one, three] = cells(await dayByDay());

      expect(three).toHaveClass('bg-ink/55', 'text-white');
      expect(one).toHaveAttribute('data-level', '1');
    });

    it('has a table of the days so far', async () => {
      renderAnalytics();
      const tile = await dayByDay();

      const table = within(tile).getByRole('table', { name: 'Spending by day, December 2026' });
      expect(
        within(table)
          .getAllByRole('columnheader')
          .map((cell) => cell.textContent),
      ).toEqual(['Day', 'Spent']);
      const rows = within(table).getAllByRole('row');
      expect(rows).toHaveLength(1 + 8);
      expect(cellsOf(rows[1]!)).toEqual(['1', '$0.00']);
      expect(cellsOf(rows[6]!)).toEqual(['6', '$390.00']);
    });

    it('draws a past month in full, with no outline for today', async () => {
      const view = { ...NOVEMBER, calendar: { days: Array(30).fill(500), costliest: null } };
      renderAnalytics('/expenses/analytics?month=2026-11', { [analyticsUrl('2026-11')]: jsonResponse(200, view) });
      const tile = await dayByDay();

      expect(grid(tile).children).toHaveLength(7 + 6 + 30);
      expect(cells(tile).every((cell) => cell.dataset.level === '4')).toBe(true);
      expect(tile.querySelector('.outline-2')).toBeNull();
      expect(within(tile).getAllByRole('row')).toHaveLength(1 + 30);
    });
  });

  describe('bills against everyday spending', () => {
    const segments = (tile: HTMLElement) =>
      [...tile.querySelectorAll<HTMLElement>('[data-segment]')].map((segment) => [
        segment.dataset.segment,
        segment.textContent,
      ]);

    it('splits bills from everything else in shares that add up to 100', async () => {
      renderAnalytics();
      const tile = await billsSplit();

      expect(tile).toHaveClass('bg-blush');
      expect(segments(tile)).toEqual([
        ['bills', '26%'],
        ['other', '74%'],
      ]);
      const [bills, other] = tile.querySelectorAll<HTMLElement>('[data-segment]');
      expect(bills).toHaveClass('bg-ink', 'text-white');
      expect(bills!.style.width).toBe('26%');
      expect(other).toHaveClass('bg-white/65', 'text-ink');
      expect(other!.style.width).toBe('74%');
      expect(tile).toHaveTextContent('Monthly bills $340.00');
      expect(tile).toHaveTextContent('Everything else $944.00');
      expect(within(tile).getByText('$340.00')).toHaveClass('num');
      expect(within(tile).getByText('$944.00')).toHaveClass('num');
    });

    it('gives the other side the rest, so rounded halves still add up', async () => {
      const view = analyticsView({ bills: { billsMinor: 1, otherMinor: 7 } });
      renderAnalytics('/expenses/analytics', { [analyticsUrl('2026-12')]: jsonResponse(200, view) });

      expect(segments(await billsSplit())).toEqual([
        ['bills', '13%'],
        ['other', '87%'],
      ]);
    });

    it('leaves out a side that is zero, and one segment fills the bar', async () => {
      const view = analyticsView({ bills: { billsMinor: 0, otherMinor: 128400 } });
      renderAnalytics('/expenses/analytics', { [analyticsUrl('2026-12')]: jsonResponse(200, view) });
      const tile = await billsSplit();

      expect(segments(tile)).toEqual([['other', '100%']]);
      expect(tile.querySelector<HTMLElement>('[data-segment]')!.style.width).toBe('100%');
      expect(tile).toHaveTextContent('Monthly bills $0.00');
      expect(tile).toHaveTextContent('Everything else $1,284.00');
    });

    it('leaves the label off a segment under 8 %, and keeps it in the chart’s description', async () => {
      const view = analyticsView({ bills: { billsMinor: 5, otherMinor: 95 } });
      renderAnalytics('/expenses/analytics', { [analyticsUrl('2026-12')]: jsonResponse(200, view) });
      const tile = await billsSplit();

      expect(segments(tile)).toEqual([
        ['bills', ''],
        ['other', '95%'],
      ]);
      const bar = within(tile).getByRole('group', { name: 'Monthly bills 5%, everything else 95%' });
      expect(bar).toHaveClass('overflow-hidden');
      // The unlabelled segment still names itself and where it goes.
      expect(within(bar).getByRole('link', { name: /^monthly bills, 5%\./ })).toBeInTheDocument();
    });

    it('draws no segment for a side that rounds to 0 % without being zero, and still lists its amount', async () => {
      const view = analyticsView({ bills: { billsMinor: 1, otherMinor: 999 } });
      renderAnalytics('/expenses/analytics', { [analyticsUrl('2026-12')]: jsonResponse(200, view) });
      const tile = await billsSplit();

      expect(segments(tile)).toEqual([['other', '100%']]);
      expect(within(tile).getByRole('group', { name: 'Monthly bills 0%, everything else 100%' })).toBeInTheDocument();
      expect(tile).toHaveTextContent('Monthly bills $0.01');
    });

    it('opens the month’s bill payments or everyday expenses in a new tab from a segment or its amount', async () => {
      renderAnalytics();
      const tile = await billsSplit();

      const hrefs = (links: HTMLElement[]) => links.map((link) => link.getAttribute('href'));
      const bar = within(tile).getByRole('group');
      expect(hrefs(within(bar).getAllByRole('link'))).toEqual([
        '/expenses?month=2026-12&type=bill',
        '/expenses?month=2026-12&type=everyday',
      ]);
      const bills = within(tile).getByRole('link', { name: /^Open monthly bills in December.*, \$340\.00$/ });
      const other = within(tile).getByRole('link', { name: /^Open everyday spending in December.*, \$944\.00$/ });
      expect(bills).toHaveAttribute('href', '/expenses?month=2026-12&type=bill');
      expect(other).toHaveAttribute('href', '/expenses?month=2026-12&type=everyday');
      for (const link of [bills, other, ...within(bar).getAllByRole('link')]) {
        expect(link).toHaveAttribute('target', '_blank');
        expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      }
    });

    it('is all bills when nothing else was spent', async () => {
      const view = analyticsView({ bills: { billsMinor: 10750, otherMinor: 0 } });
      renderAnalytics('/expenses/analytics', { [analyticsUrl('2026-12')]: jsonResponse(200, view) });

      expect(segments(await billsSplit())).toEqual([['bills', '100%']]);
    });
  });

  describe('income against spending', () => {
    it('compares a past month’s share kept with the first of the three', async () => {
      renderAnalytics('/expenses/analytics?month=2026-11', { [analyticsUrl('2026-11')]: jsonResponse(200, NOVEMBER) });

      expect(await income()).toHaveTextContent('You kept 32% of November’s income, down from 45% in September.');
    });

    it('shows income against spending with the share kept so far this month', async () => {
      renderAnalytics();
      const tile = await income();

      expect(tile).toHaveClass('bg-lilac');
      expect(tile).toHaveTextContent('So far you’ve kept 68% of December’s income.');
      const chart = tile.querySelector('[data-chart="income"]')!;
      expect(chart.textContent).toBe('OctNovDec');
      const incomeBars = [...chart.querySelectorAll<HTMLElement>('[data-bar="income"]')];
      const spentBars = [...chart.querySelectorAll<HTMLElement>('[data-bar="spent"]')];
      expect(incomeBars).toHaveLength(3);
      expect(spentBars).toHaveLength(3);
      expect(incomeBars[0]).toHaveClass('bg-ink/18');
      expect(spentBars[0]).toHaveClass('bg-ink');
      // Both are scaled together: the largest figure, November's income of $8,000.00, fills 80 px.
      const heights = (bars: HTMLElement[]) => bars.map((bar) => parseFloat(bar.style.height));
      expect(heights(incomeBars)).toEqual([70, 80, 40]);
      heights(spentBars).forEach((height, i) => expect(height).toBeCloseTo([42, 54.75, 12.84][i]!));

      const legend = within(tile).getByRole('list', { name: 'Legend' });
      expect(
        within(legend)
          .getAllByRole('listitem')
          .map((item) => item.textContent),
      ).toEqual(['Income', 'Spent']);

      const table = within(tile).getByRole('table', { name: 'Income and spending by month' });
      expect(
        within(table)
          .getAllByRole('columnheader')
          .map((cell) => cell.textContent),
      ).toEqual(['Month', 'Income', 'Spent', 'Kept']);
      const rows = within(table).getAllByRole('row');
      expect(rows).toHaveLength(1 + 3);
      expect(cellsOf(rows[3]!)).toEqual(['December 2026', '$4,000.00', '$1,284.00', '$2,716.00']);
    });

    it('opens a month’s income on Transactions and its spending on Expenses, each in a new tab', async () => {
      renderAnalytics();
      const chart = (await income()).querySelector<HTMLElement>('[data-chart="income"]')!;

      const links = [...chart.querySelectorAll<HTMLAnchorElement>('a')];
      expect(links.map((link) => link.getAttribute('href'))).toEqual(
        ['2026-10', '2026-11', '2026-12'].flatMap((month) => [
          `/transactions?month=${month}&kind=income`,
          `/expenses?month=${month}`,
        ]),
      );
      expect(links[0]).toHaveAttribute('aria-label', 'Open income in October 2026 in a new tab');
      expect(links[1]).toHaveAttribute('aria-label', 'Open spending in October 2026 in a new tab');
      for (const link of links) {
        expect(link).toHaveAttribute('target', '_blank');
        expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      }
    });

    it('leaves a bar of nothing without a link', async () => {
      const view = analyticsView({ income: [{ month: '2026-12', incomeMinor: 0, spentMinor: 30000 }] });
      renderAnalytics('/expenses/analytics', { [analyticsUrl('2026-12')]: jsonResponse(200, view) });
      const chart = (await income()).querySelector<HTMLElement>('[data-chart="income"]')!;

      expect([...chart.querySelectorAll<HTMLAnchorElement>('a')].map((link) => link.getAttribute('href'))).toEqual([
        '/expenses?month=2026-12',
      ]);
    });

    it('writes a month that spent more than it earned as a negative amount kept', async () => {
      const view = analyticsView({ income: [{ month: '2026-12', incomeMinor: 100000, spentMinor: 112000 }] });
      renderAnalytics('/expenses/analytics', { [analyticsUrl('2026-12')]: jsonResponse(200, view) });
      const tile = await income();

      expect(tile).toHaveTextContent('So far you’ve spent 12% more than December’s income.');
      expect(cellsOf(within(tile).getAllByRole('row')[1]!)).toEqual([
        'December 2026',
        '$1,000.00',
        '$1,120.00',
        '-$120.00',
      ]);
    });

    it('says when the last month has no income, and still draws the bars', async () => {
      const view = analyticsView({ income: [{ month: '2026-12', incomeMinor: 0, spentMinor: 30000 }] });
      renderAnalytics('/expenses/analytics', { [analyticsUrl('2026-12')]: jsonResponse(200, view) });
      const tile = await income();

      expect(tile).toHaveTextContent('No income recorded in December yet.');
      expect(tile.querySelectorAll('[data-bar="spent"]')).toHaveLength(1);
    });
  });

  describe('biggest expenses', () => {
    it('lists the biggest expenses with category, date and account, and the account’s own amount in another currency', async () => {
      renderAnalytics();
      const tile = await biggest();

      expect(tile).toHaveClass('bg-white');
      const rows = within(within(tile).getByRole('list')).getAllByRole('listitem');
      expect(rows.map((row) => row.textContent)).toEqual([
        'Weekly shopGroceries, Dec 6, Kapital USD$390.00',
        'HeadphonesShopping, Dec 4, Kapital Bank, 340.00 ₼$200.00',
        'ClaudeSubscriptions, Dec 1, Kapital USD$100.00',
      ]);
      expect(within(rows[1]!).getByText('340.00 ₼')).toHaveClass('num');
      expect(within(rows[0]!).getByText('$390.00')).toHaveClass('num');
    });

    it('opens each expense on the Spending page over its day, in a new tab', async () => {
      renderAnalytics();
      const tile = await biggest();

      const links = within(tile).getAllByRole('link');
      expect(links.map((link) => link.getAttribute('href'))).toEqual([
        '/expenses?month=2026-12&day=2026-12-06&tx=tx-1',
        '/expenses?month=2026-12&day=2026-12-04&tx=tx-2',
        '/expenses?month=2026-12&day=2026-12-01&tx=tx-3',
      ]);
      expect(links[0]).toHaveAttribute('aria-label', 'Open Weekly shop from Dec 6 in a new tab');
      expect(links[0]).toHaveAttribute('target', '_blank');
      expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer');
    });

    it('keeps the account’s own amount on the line when the rest of it is cut short', async () => {
      renderAnalytics();
      const tile = await biggest();

      const native = within(tile).getByText('340.00 ₼');
      expect(native.parentElement).toHaveClass('shrink-0');
      expect(native.parentElement).toHaveTextContent(', 340.00 ₼');
      expect(native.parentElement!.previousElementSibling).toHaveClass('truncate');
    });

    it('leaves the category out of an expense that has none', async () => {
      const [first] = analyticsView().biggest;
      const view = analyticsView({ biggest: [{ ...first!, categoryName: null }] });
      renderAnalytics('/expenses/analytics', { [analyticsUrl('2026-12')]: jsonResponse(200, view) });
      const tile = await biggest();

      expect(tile).toHaveTextContent('Dec 6, Kapital USD');
      expect(tile).not.toHaveTextContent('null');
    });

    it('is named for the month when it is a past one', async () => {
      renderAnalytics('/expenses/analytics?month=2026-11', {
        [analyticsUrl('2026-11')]: jsonResponse(200, NOVEMBER),
      });

      expect(await biggest('Biggest in November')).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Biggest this month' })).not.toBeInTheDocument();
    });
  });

  it('truncates a 60-character expense title and fits 1,234,567.89 ₼', async () => {
    const user = userEvent.setup();
    const long = 'An expense titled with sixty characters, which goes on and o';
    expect(long).toHaveLength(60);
    const view = analyticsView({
      currency: 'AZN',
      bills: { billsMinor: 123456789, otherMinor: 123456789 },
      biggest: [
        {
          transactionId: 'tx-long',
          title: long,
          categoryName: 'A category named with sixty characters, which goes on and on',
          date: '2026-12-06',
          accountName: 'An account named with sixty characters, which goes on and on',
          amountMinor: 123456789,
          nativeMinor: 7234567,
          nativeCurrency: 'EUR',
        },
      ],
    });
    renderAnalytics('/expenses/analytics', { [analyticsUrl('2026-12', 'AZN')]: jsonResponse(200, view) });
    await pace();
    await user.click(screen.getByRole('button', { name: 'Show in AZN' }));

    const tile = await biggest();
    const title = within(tile).getByText(long);
    expect(title).toHaveClass('truncate');
    expect(title.parentElement).toHaveClass('min-w-0');
    const amount = within(tile).getByText('1,234,567.89 ₼');
    expect(amount).toHaveClass('num', 'shrink-0');
    expect(tile).toHaveTextContent('72,345.67 EUR');
    expect(tile.querySelector('li > a > div:first-child > p:nth-child(2) > span:first-child')).toHaveClass('truncate');

    const split = await billsSplit();
    expect(split).toHaveTextContent('Monthly bills 1,234,567.89 ₼');
    expect(split).toHaveTextContent('Everything else 1,234,567.89 ₼');
    expect(document.body.textContent).not.toMatch(/NaN|Infinity/);
  });

  it('says what is missing in each chart for an empty month, with no NaN anywhere', async () => {
    const { container } = renderAnalytics('/expenses/analytics', {
      [analyticsUrl('2026-12')]: jsonResponse(200, emptyAnalyticsView()),
    });

    for (const tile of [donut, dayByDay, billsSplit, biggest]) {
      expect(within(await tile()).getByText('Nothing spent in December yet.')).toBeInTheDocument();
    }
    expect(within(await sixMonths()).getByText('No spending in these six months.')).toBeInTheDocument();
    expect(within(await income()).getByText('No income or spending in these months.')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Spending by category' })).not.toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Income and spending by month' })).not.toBeInTheDocument();
    expect(within(await pace()).getByLabelText('$0.00')).toBeInTheDocument();
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
    expect(document.body.textContent).not.toMatch(/NaN|Infinity/);
  });

  it('says a past month with nothing spent in the past tense', async () => {
    renderAnalytics('/expenses/analytics?month=2026-11', {
      [analyticsUrl('2026-11')]: jsonResponse(200, emptyAnalyticsView('2026-11', 'past')),
    });

    expect(within(await donut()).getByText('Nothing was spent in November.')).toBeInTheDocument();
    expect(
      within(await biggest('Biggest in November')).getByText('Nothing was spent in November.'),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/NaN|Infinity/);
  });
});
