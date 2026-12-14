import { MONEY_TILES, type NetWorthTile } from '@magnetary/shared';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { netWorthTile } from './NetWorthTile';

const DATA: NetWorthTile = {
  totalMinor: 1243000,
  banksMinor: 420000,
  cryptoMinor: 823000,
  changeMonthMinor: 37400,
  changeMonthPct: 0.031,
  line: [
    { date: '2026-11-09', totalMinor: 1000000 },
    { date: '2026-11-30', totalMinor: 1205600 },
    { date: '2026-12-08', totalMinor: 1243000 },
  ],
};

function renderTile(data: Partial<NetWorthTile> = {}, currency: 'USD' | 'AZN' = 'USD') {
  const { Component } = netWorthTile;
  return render(
    <MemoryRouter>
      <Component data={{ ...DATA, ...data }} currency={currency} today="2026-12-08" />
    </MemoryRouter>,
  );
}

const tile = () => screen.getByRole('region', { name: 'Net worth' });

describe('NetWorthTile', () => {
  it('is the hero Net worth tile in the money slot of Home', () => {
    expect(netWorthTile).toMatchObject({ id: MONEY_TILES.netWorth, title: 'Net worth', order: 20, size: 'hero' });
  });

  it('shows the total, then Banks and Crypto, and links to Accounts', () => {
    renderTile();

    expect(within(tile()).getByLabelText('$12,430.00')).toBeInTheDocument();
    expect(within(tile()).getByText('Banks').parentElement).toHaveTextContent('Banks $4,200.00');
    expect(within(tile()).getByText('Crypto').parentElement).toHaveTextContent('Crypto $8,230.00');
    expect(within(tile()).getByRole('link', { name: 'Net worth' })).toHaveAttribute('href', '/accounts');
    expect(tile()).toHaveClass('bg-teal', 'text-white');
  });

  it('writes the amounts in the currency they came in', () => {
    renderTile({}, 'AZN');

    expect(within(tile()).getByLabelText('12,430.00 ₼')).toBeInTheDocument();
    expect(within(tile()).getByLabelText('4,200.00 ₼')).toBeInTheDocument();
  });

  describe('the change this month', () => {
    it('shows a rise as a percentage in a mint pill with teal text', () => {
      renderTile();

      expect(screen.getByText('+3.1% this month')).toHaveClass('bg-mint', 'text-teal', 'rounded-full');
    });

    it('shows a fall as a percentage in a blush pill with ink text and a typographic minus', () => {
      renderTile({ changeMonthMinor: -30000, changeMonthPct: -0.024 });

      expect(screen.getByText('−2.4% this month')).toHaveClass('bg-blush', 'text-ink', 'rounded-full');
    });

    it('shows the amount when there is no percentage, with the sign', () => {
      renderTile({ changeMonthPct: null });
      expect(screen.getByText('+$374.00 this month')).toHaveClass('bg-mint');
    });

    it('shows a fall in amount in blush when there is no percentage', () => {
      renderTile({ changeMonthMinor: -37400, changeMonthPct: null }, 'AZN');
      expect(screen.getByText('−374.00 ₼ this month')).toHaveClass('bg-blush');
    });

    it('shows no pill without a snapshot from last month', () => {
      renderTile({ changeMonthMinor: null, changeMonthPct: null });

      expect(screen.queryByText(/this month/)).not.toBeInTheDocument();
    });
  });

  describe('the 30-day line', () => {
    it('draws the line with its text alternative', () => {
      renderTile();

      const line = within(tile()).getByRole('img', {
        name: 'Net worth over the last 30 days, from $10,000.00 to $12,430.00',
      });
      expect(line.tagName.toLowerCase()).toBe('svg');
      expect(line.querySelector('polyline')).not.toBeNull();
      expect(line).toHaveClass('stroke-mint');
    });

    it('spaces the points by date and puts the higher total higher up', () => {
      renderTile();

      const points = screen
        .getByRole('img')
        .querySelector('polyline')!
        .getAttribute('points')!
        .split(' ')
        .map((point) => point.split(',').map(Number) as [number, number]);
      const [first, middle, last] = points as [[number, number], [number, number], [number, number]];
      expect(first[0]).toBe(0);
      // 21 of the 29 days between the first and the last point.
      expect(middle[0] / last[0]).toBeCloseTo(21 / 29, 2);
      expect(last[1]).toBeLessThan(first[1]);
    });

    it.each([[[]], [[{ date: '2026-12-08', totalMinor: 1243000 }]]])('draws none below two points (%j)', (line) => {
      renderTile({ line });

      expect(screen.queryByRole('img')).not.toBeInTheDocument();
    });

    it('draws a flat line when the total never changed', () => {
      renderTile({
        line: [
          { date: '2026-12-07', totalMinor: 500 },
          { date: '2026-12-08', totalMinor: 500 },
        ],
      });

      const ys = screen
        .getByRole('img')
        .querySelector('polyline')!
        .getAttribute('points')!
        .split(' ')
        .map((point) => point.split(',')[1]);
      expect(new Set(ys).size).toBe(1);
    });
  });

  it('shows the total at 44 px, and steps down to 34 px past 11 characters', () => {
    const { unmount } = renderTile();
    expect(within(tile()).getByLabelText('$12,430.00')).toHaveClass('text-[44px]');
    unmount();

    renderTile({ totalMinor: 123456789, banksMinor: 123456789, cryptoMinor: 0 }, 'AZN');
    const total = within(tile()).getAllByLabelText('1,234,567.89 ₼')[0]!;
    expect(total).toHaveClass('text-[34px]');
    expect(total).not.toHaveClass('text-[44px]');
  });
});
