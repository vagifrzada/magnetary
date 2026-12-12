import {
  EXPENSES_TILES,
  type BillsTile,
  type DisplayCurrency,
  type LimitView,
  type PaceTile,
  type SpentTile,
} from '@magnetary/shared';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { TileSpec } from '../../types';
import { billsTile } from './BillsTile';
import { paceTile } from './PaceTile';
import { spentTile } from './SpentTile';

// The expenses tiles on Home. "Today" is Tuesday 2026-12-08 unless a test says otherwise.

function renderTile(
  spec: TileSpec,
  data: unknown,
  { currency = 'USD', today = '2026-12-08' }: { currency?: DisplayCurrency; today?: string } = {},
) {
  const { Component } = spec;
  return render(
    <MemoryRouter>
      <Component data={data} currency={currency} today={today} />
    </MemoryRouter>,
  );
}

const next = (name: string, dueDate: string, overdue = false) => ({ name, dueDate, overdue });

const bills = (over: Partial<BillsTile> = {}): BillsTile => ({
  month: '2026-12',
  paid: 2,
  total: 5,
  hasBills: true,
  dueMinor: 11800,
  next: next('Spotify', '2026-12-12'),
  ...over,
});

describe('BillsTile', () => {
  const tile = () => screen.getByRole('region', { name: 'Monthly bills (December)' });

  it('is the half-width Monthly bills tile on blush, titled by its month and linking to Expenses', () => {
    renderTile(billsTile, bills());

    expect(billsTile).toMatchObject({ id: EXPENSES_TILES.bills, title: 'Monthly bills', order: 40, size: 'half' });
    expect(tile()).toHaveClass('bg-blush');
    expect(within(tile()).getByRole('link', { name: 'Monthly bills (December)' })).toHaveAttribute('href', '/expenses');
  });

  it('shows how many bills are paid, with the word paid for a screen reader only', () => {
    renderTile(billsTile, bills());

    expect(within(tile()).getByText('2 of 5')).toHaveClass('num');
    expect(within(tile()).getByText('paid')).toHaveClass('sr-only');
  });

  it('writes what is still due in the display currency', () => {
    renderTile(billsTile, bills(), { currency: 'AZN' });

    expect(tile()).toHaveTextContent('118.00 ₼ still due. Spotify next, Sat');
  });

  it.each([
    ['overdue', next('Spotify', '2026-12-09', true), 'Spotify overdue since Dec 9'],
    ['due today', next('Spotify', '2026-12-08'), 'Spotify due today'],
    ['due tomorrow', next('Spotify', '2026-12-09'), 'Spotify next, Wed'],
    ['four days ahead', next('Spotify', '2026-12-12'), 'Spotify next, Sat'],
    ['six days ahead', next('Spotify', '2026-12-14'), 'Spotify next, Mon'],
    ['a week ahead', next('Spotify', '2026-12-15'), 'Spotify next, Dec 15'],
    ['next month', next('Rent', '2027-01-01'), 'Rent next, Jan 1'],
  ])('says when the next bill is: %s', (_, upcoming, wording) => {
    renderTile(billsTile, bills({ next: upcoming }));

    expect(tile()).toHaveTextContent(`$118.00 still due. ${wording}`);
  });

  it('says All paid, with the next bill when one is coming', () => {
    renderTile(billsTile, bills({ paid: 5, dueMinor: 0, next: next('Rent', '2027-01-01') }));

    expect(tile()).toHaveTextContent('All paid. Rent next, Jan 1');
    expect(tile()).not.toHaveTextContent('still due');
  });

  it('says only All paid when there is no next bill', () => {
    renderTile(billsTile, bills({ paid: 5, dueMinor: 0, next: null }));

    expect(within(tile()).getByText('All paid.')).toBeInTheDocument();
  });

  it('truncates a long bill name to one line, within the tile, and keeps the rest of the wording', () => {
    const long = 'A bill with a name that goes on and on and on and on and on!';
    expect(long).toHaveLength(60);
    renderTile(billsTile, bills({ next: next(long, '2026-12-12') }));

    expect(within(tile()).getByText(long)).toHaveClass('truncate', 'max-w-full');
    expect(tile()).toHaveTextContent(`still due. ${long} next, Sat`);
  });

  it('asks for the first bill when none exists at all', () => {
    renderTile(billsTile, bills({ paid: 0, total: 0, hasBills: false, dueMinor: 0, next: null }));

    expect(within(tile()).getByText('No bills yet. Add the ones you pay every month.')).toBeInTheDocument();
    expect(within(tile()).queryByText(/of 0/)).not.toBeInTheDocument();
    expect(tile()).not.toHaveTextContent('Nothing due');
  });

  it('says nothing is due this month, not All paid or No bills yet, when bills exist but none fall due', () => {
    renderTile(billsTile, bills({ paid: 0, total: 0, dueMinor: 0, next: null }));

    expect(tile()).toHaveTextContent('Nothing due in December.');
    expect(tile()).not.toHaveTextContent('All paid');
    expect(tile()).not.toHaveTextContent('No bills yet');
    expect(within(tile()).queryByText(/of 0/)).not.toBeInTheDocument();
  });

  it('names the next bill after saying nothing is due this month', () => {
    renderTile(billsTile, bills({ paid: 0, total: 0, dueMinor: 0, next: next('Domain', '2027-01-02') }));

    expect(tile()).toHaveTextContent('Nothing due in December. Domain next, Jan 2');
    expect(tile()).not.toHaveTextContent('still due');
  });

  it('still says what is due when a rounded amount comes to nothing', () => {
    renderTile(billsTile, bills({ paid: 4, total: 5, dueMinor: 0, next: null }));

    expect(tile()).toHaveTextContent('$0.00 still due.');
    expect(tile()).not.toHaveTextContent('All paid');
  });
});

/** A month of running totals that climbs by `step` a day. */
const climb = (days: number, step: number) => Array.from({ length: days }, (_, i) => (i + 1) * step);

const pace = (over: Partial<PaceTile> = {}): PaceTile => ({
  month: '2026-12',
  spentMinor: 128400,
  projectedMinor: 362000,
  thisMonth: climb(11, 11672),
  lastMonth: climb(30, 4800),
  ...over,
});

describe('PaceTile', () => {
  const tile = () => screen.getByRole('region', { name: 'Spending pace' });

  it('is the half-width Spending pace tile on white, linking to the analytics tab', () => {
    renderTile(paceTile, pace(), { today: '2026-12-11' });

    expect(paceTile).toMatchObject({ id: EXPENSES_TILES.pace, title: 'Spending pace', order: 60, size: 'half' });
    expect(tile()).toHaveClass('bg-white');
    expect(within(tile()).getByRole('link', { name: 'Spending pace' })).toHaveAttribute(
      'href',
      '/expenses?tab=analytics',
    );
  });

  it('shows what is spent and where the month is heading', () => {
    renderTile(paceTile, pace({ spentMinor: 128400, projectedMinor: 362000 }), { today: '2026-12-11' });

    expect(within(tile()).getByLabelText('$1,284.00')).toHaveClass('text-[26px]');
    expect(tile()).toHaveTextContent('About $3,620.00 by Dec 31');
  });

  it('writes the amounts in the currency it came in', () => {
    renderTile(paceTile, pace(), { currency: 'AZN', today: '2026-12-11' });

    expect(tile()).toHaveTextContent('About 3,620.00 ₼ by Dec 31');
  });

  it('draws this month as a solid teal line and last month as a dashed ink one, hidden from a screen reader', () => {
    const { container } = renderTile(paceTile, pace(), { today: '2026-12-11' });

    const svg = container.querySelector('svg')!;
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    const lines = svg.querySelectorAll('polyline');
    expect(lines).toHaveLength(2);
    const [last, current] = [...lines] as [SVGPolylineElement, SVGPolylineElement];
    expect(current).toHaveClass('stroke-teal');
    expect(current).not.toHaveAttribute('stroke-dasharray');
    expect(last).toHaveClass('stroke-ink/30');
    expect(last).toHaveAttribute('stroke-dasharray');
    expect(current.getAttribute('points')!.split(' ')).toHaveLength(11);
    expect(last.getAttribute('points')!.split(' ')).toHaveLength(30);
  });

  it('says in words how last month stood on the same day, for a screen reader only', () => {
    const lastMonth = climb(30, 100);
    lastMonth[10] = 146000;
    renderTile(paceTile, pace({ lastMonth }), { today: '2026-12-11' });

    expect(within(tile()).getByText('By Nov 11 last month: $1,460.00.')).toHaveClass('sr-only');
  });

  it('falls back to the last day of a shorter last month', () => {
    const lastMonth = climb(30, 100);
    renderTile(paceTile, pace({ thisMonth: climb(31, 100), lastMonth }), { today: '2026-12-31' });

    expect(within(tile()).getByText('By Nov 30 last month: $30.00.')).toBeInTheDocument();
  });

  it('steps the figure down a size when it is long, so it stays inside the half-width tile', () => {
    renderTile(paceTile, pace({ spentMinor: 1234567 }), { today: '2026-12-11' });
    expect(within(tile()).getByLabelText('$12,345.67')).toHaveClass('text-[22px]');
    expect(within(tile()).getByLabelText('$12,345.67')).not.toHaveClass('text-[26px]');
  });

  it('steps down by the digits, not by the currency symbol: 1,284.00 ₼ is as wide as $1,284.00', () => {
    renderTile(paceTile, pace({ spentMinor: 128400 }), { currency: 'AZN', today: '2026-12-11' });
    expect(within(tile()).getByLabelText('1,284.00 ₼')).toHaveClass('text-[26px]');
  });

  it('draws a flat line and says $0.00 when nothing was spent', () => {
    const { container } = renderTile(
      paceTile,
      pace({ spentMinor: 0, projectedMinor: 0, thisMonth: [0, 0, 0], lastMonth: [0, 0, 0] }),
      { today: '2026-12-03' },
    );

    expect(tile()).toHaveTextContent('About $0.00 by Dec 31');
    expect(container.querySelector('polyline')!.getAttribute('points')).not.toContain('NaN');
  });
});

const limit = (name: string, spentMinor: number, limitMinor: number, currency: DisplayCurrency = 'AZN'): LimitView => ({
  categoryId: name,
  name,
  limitMinor,
  currency,
  spentMinor,
  unpaidBillsMinor: 0,
  remainingMinor: limitMinor - spentMinor,
  ratio: spentMinor / limitMinor,
  state: spentMinor >= limitMinor ? 'over' : spentMinor * 5 >= limitMinor * 4 ? 'warn' : 'ok',
});

const spent = (over: Partial<SpentTile> = {}): SpentTile => ({
  month: '2026-12',
  totalMinor: 88000,
  comparedTo: '2026-11-11',
  lastMonthToDateMinor: 100000,
  limits: [],
  ...over,
});

describe('SpentTile', () => {
  const tile = () => screen.getByRole('region', { name: 'Spent in December' });

  it('is the wide Spent this month tile on mint, titled by its month and linking to the analytics tab', () => {
    renderTile(spentTile, spent());

    expect(spentTile).toMatchObject({ id: EXPENSES_TILES.spent, title: 'Spent this month', order: 70, size: 'wide' });
    expect(tile()).toHaveClass('bg-mint');
    expect(within(tile()).getByRole('link', { name: 'Spent in December' })).toHaveAttribute(
      'href',
      '/expenses?tab=analytics',
    );
    expect(within(tile()).getByLabelText('$880.00')).toBeInTheDocument();
  });

  it.each([
    ['less', 88000, 100000, '12% less than by Nov 11'],
    ['more', 108000, 100000, '8% more than by Nov 11'],
    ['the same', 100000, 100000, 'The same as by Nov 11'],
    ['a half percent, rounded up', 87500, 100000, '13% less than by Nov 11'],
    ['too little to show as a percent', 100300, 100000, 'The same as by Nov 11'],
  ])('compares with last month by the same day: %s', (_, totalMinor, lastMonthToDateMinor, wording) => {
    renderTile(spentTile, spent({ totalMinor, lastMonthToDateMinor }));

    const pill = within(tile()).getByText(wording);
    expect(pill).toHaveClass('bg-white', 'text-ink', 'rounded-full');
  });

  it('shows no comparison when nothing was spent by that day last month', () => {
    renderTile(spentTile, spent({ lastMonthToDateMinor: 0 }));

    expect(within(tile()).queryByText(/than by|The same as/)).not.toBeInTheDocument();
  });

  it('lists each limit with a bar labelled with what is spent and the limit, and the amounts beside it', () => {
    renderTile(
      spentTile,
      spent({ limits: [limit('Groceries', 42000, 50000), limit('Subscriptions', 2000, 5000, 'USD')] }),
    );

    expect(within(tile()).getByRole('progressbar', { name: 'Groceries 420.00 / 500.00 ₼' })).toHaveAttribute(
      'data-state',
      'warn',
    );
    expect(within(tile()).getByRole('progressbar', { name: 'Subscriptions $20.00 / $50.00' })).toHaveAttribute(
      'data-state',
      'ok',
    );
    expect(within(tile()).getByText('Groceries')).toBeInTheDocument();
    expect(within(tile()).getByText('420.00 / 500.00 ₼')).toHaveClass('num');
    expect(within(tile()).getByText('$20.00 / $50.00')).not.toHaveClass('text-pomegranate');
  });

  it('writes a limit that is over in pomegranate and fills its bar', () => {
    renderTile(spentTile, spent({ limits: [limit('Groceries', 62000, 50000)] }));

    expect(within(tile()).getByText('620.00 / 500.00 ₼')).toHaveClass('text-pomegranate');
    expect(within(tile()).getByRole('progressbar', { name: 'Groceries 620.00 / 500.00 ₼' })).toHaveAttribute(
      'data-state',
      'over',
    );
  });

  it('truncates a long category name to one line', () => {
    const long = 'A category with a name that goes on and on and on and on, on';
    expect(long).toHaveLength(60);
    renderTile(spentTile, spent({ limits: [limit(long, 100, 50000)] }));

    expect(within(tile()).getByText(long)).toHaveClass('truncate');
  });

  it('asks for a first limit, linking to Settings, when there are none', () => {
    renderTile(spentTile, spent({ limits: [] }));

    expect(tile()).toHaveTextContent('No limits set. Add one in Settings.');
    expect(within(tile()).getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
    expect(within(tile()).queryByRole('progressbar')).not.toBeInTheDocument();
  });
});
