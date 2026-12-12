import type { AnalyticsCategory, AnalyticsView } from '@board/shared';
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
import { NOW } from '../checklistFixtures';
import { ExpensesPage } from '../ExpensesPage';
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

function renderAnalytics(entry = '/expenses?tab=analytics', routes: Record<string, Route> = {}) {
  const fetchMock = mockApi({ [analyticsUrl('2026-12')]: jsonResponse(200, analyticsView()), ...routes });
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retry: false } });
  const router = createMemoryRouter(
    [
      {
        path: '/expenses',
        element: (
          <QueryClientProvider client={client}>
            <CurrencyProvider>
              <MotionConfig reducedMotion="user">
                <ToastProvider>
                  <UseAzn />
                  <ExpensesPage />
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
    const { router, fetchMock } = renderAnalytics('/expenses?tab=analytics', {
      [analyticsUrl('2026-11')]: jsonResponse(200, NOVEMBER),
      [analyticsUrl('2026-12', 'AZN')]: jsonResponse(200, analyticsView({ currency: 'AZN' })),
    });
    await pace();

    await user.click(screen.getByRole('button', { name: 'Previous month' }));

    expect(await loaded('Spent in November')).toBeInTheDocument();
    expect(router.state.location.search).toBe('?tab=analytics&month=2026-11');
    expect(switcher()).toHaveTextContent('November 2026Last month');
    expect(requestsTo(fetchMock, analyticsUrl('2026-11'))).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Next month' }));

    expect(await pace()).toBeInTheDocument();
    expect(router.state.location.search).toBe('?tab=analytics');

    await user.click(screen.getByRole('button', { name: 'Show in AZN' }));

    await waitFor(() => expect(requestsTo(fetchMock, analyticsUrl('2026-12', 'AZN'))).toHaveLength(1));
    expect(await screen.findByLabelText('1,284.00 ₼')).toBeInTheDocument();
  });

  it('says a future month hasn’t started and asks for nothing', async () => {
    const { fetchMock } = renderAnalytics('/expenses?tab=analytics&month=2027-01');

    expect(await screen.findByText('January 2027 hasn’t started yet.')).toBeInTheDocument();
    expect(switcher()).toHaveTextContent('January 2027Next month');
    expect(screen.queryByRole('region', { name: 'Spent so far' })).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.filter(([input]) => String(input).includes('/analytics'))).toHaveLength(0);
  });

  it('shows the rates message for rates_missing and Couldn’t load analytics. otherwise, with Try again', async () => {
    const user = userEvent.setup();
    let answer: () => Response = () => jsonResponse(503, { error: 'rates_missing' });
    renderAnalytics('/expenses?tab=analytics', { [analyticsUrl('2026-12')]: () => answer() });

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
    renderAnalytics('/expenses?tab=analytics', { [analyticsUrl('2026-11')]: () => november.promise });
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
    renderAnalytics('/expenses?tab=analytics', { [analyticsUrl('2026-12', 'AZN')]: () => azn.promise });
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

    it('draws the lines on a hidden chart: this month solid butter with a dot, last month dashed mint, a dotted projection', async () => {
      renderAnalytics();
      const tile = await pace();

      const svg = tile.querySelector('svg[data-pace]')!;
      expect(svg).toHaveAttribute('aria-hidden', 'true');
      const [last, current, projection] = [...svg.querySelectorAll('polyline')];
      expect(last).toHaveClass('stroke-mint');
      expect(last).toHaveAttribute('stroke-dasharray');
      expect(current).toHaveClass('stroke-butter');
      expect(current).not.toHaveAttribute('stroke-dasharray');
      expect(projection).toHaveClass('stroke-butter/55');
      expect(projection).toHaveAttribute('stroke-dasharray');
      expect(svg.querySelectorAll('circle')).toHaveLength(1);
    });

    it('shows a past month’s total with no projection', async () => {
      renderAnalytics('/expenses?tab=analytics&month=2026-11', {
        [analyticsUrl('2026-11')]: jsonResponse(200, NOVEMBER),
      });
      const tile = await loaded('Spent in November');

      expect(within(tile).getByLabelText('$5,475.00')).toBeInTheDocument();
      expect(within(tile).getByText('30% more than by Oct 31')).toBeInTheDocument();
      expect(tile).not.toHaveTextContent('At this pace');
      expect(tile.querySelector('svg[data-pace] polyline:nth-of-type(3)')).toBeNull();
      expect(within(tile).getByRole('table', { name: 'Spending pace, November 2026' })).toBeInTheDocument();
    });

    it('shows no comparison pill when last month had spent nothing by then', async () => {
      const view = analyticsView();
      renderAnalytics('/expenses?tab=analytics', {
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
      expect(tile.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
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
      renderAnalytics('/expenses?tab=analytics', { [analyticsUrl('2026-12')]: jsonResponse(200, view) });

      expect(await names()).toEqual([
        'Category a$90.00',
        'Category b$80.00',
        'Category c$70.00',
        'Category d$60.00',
        'Category e$50.00',
        'Category h$20.00, over',
        'Other categories$80.00',
      ]);
    });

    it('truncates a 60-character category name', async () => {
      const long = 'A category named with sixty characters, which goes on and on';
      expect(long).toHaveLength(60);
      const view = analyticsView({
        categories: [{ categoryId: 'cat-long', name: long, spentMinor: 128400, over: false }],
      });
      renderAnalytics('/expenses?tab=analytics', { [analyticsUrl('2026-12')]: jsonResponse(200, view) });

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
      expect(chart).toHaveAttribute('aria-hidden', 'true');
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

    it('draws no projection for a past month', async () => {
      renderAnalytics('/expenses?tab=analytics&month=2026-11', {
        [analyticsUrl('2026-11')]: jsonResponse(200, NOVEMBER),
      });
      const tile = await sixMonths();

      expect(tile.querySelectorAll('[data-bar="spent"]')).toHaveLength(6);
      expect(tile.querySelectorAll('[data-bar="projection"]')).toHaveLength(0);
    });
  });

  it('says what is missing in a month with nothing spent, with no NaN anywhere', async () => {
    const { container } = renderAnalytics('/expenses?tab=analytics', {
      [analyticsUrl('2026-12')]: jsonResponse(200, emptyAnalyticsView()),
    });

    expect(await screen.findByText('Nothing spent in December yet.')).toBeInTheDocument();
    expect(await screen.findByText('No spending in these six months.')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Spending by category' })).not.toBeInTheDocument();
    expect(within(await pace()).getByLabelText('$0.00')).toBeInTheDocument();
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
    expect(document.body.textContent).not.toMatch(/NaN|Infinity/);
  });

  it('says a past month with nothing spent in the past tense', async () => {
    renderAnalytics('/expenses?tab=analytics&month=2026-11', {
      [analyticsUrl('2026-11')]: jsonResponse(200, emptyAnalyticsView('2026-11', 'past')),
    });

    expect(await screen.findByText('Nothing was spent in November.')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/NaN|Infinity/);
  });
});
