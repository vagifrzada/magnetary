import { GOALS_TILES, type GoalsWeekTile } from '@magnetary/shared';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { goalsTile } from './GoalsTile';

// The Goals tile on Home. "Today" is Tuesday 2026-12-08, in week 2026-W50.

function renderTile(data: GoalsWeekTile) {
  const { Component } = goalsTile;
  return render(
    <MemoryRouter>
      <Component data={data} currency="USD" today="2026-12-08" />
    </MemoryRouter>,
  );
}

const SAVE = { title: 'Save $10k', current: '6200.00', target: '10000.00', unit: '$', percent: 62 };

const tile = (over: Partial<GoalsWeekTile> = {}): GoalsWeekTile => ({
  week: '2026-W50',
  done: 1,
  total: 3,
  furthest: SAVE,
  ...over,
});

const region = () => screen.getByRole('region', { name: 'Goals' });

describe('GoalsTile', () => {
  it('is the wide lilac Goals tile that opens the Goals page, after pace and before spent', () => {
    renderTile(tile());

    expect(goalsTile).toMatchObject({ id: GOALS_TILES.week, title: 'Goals', order: 65, size: 'wide' });
    expect(region()).toHaveClass('bg-lilac');
    expect(within(region()).getByRole('link', { name: 'Goals' })).toHaveAttribute('href', '/goals');
  });

  it('shows this week’s ticked count with its bar', () => {
    renderTile(tile());

    expect(within(region()).getByText('This week')).toBeInTheDocument();
    expect(within(region()).getByText('1 of 3')).toHaveClass('num');
    expect(within(region()).getByText('done')).toHaveClass('sr-only');
    expect(within(region()).getByRole('progressbar', { name: 'This week’s goals done' })).toHaveAttribute(
      'aria-valuenow',
      '33',
    );
  });

  it('sets the count and the furthest goal side by side as 26 px figures', () => {
    renderTile(tile());

    const count = within(region()).getByText('1 of 3');
    const percent = within(region()).getByText('62%');
    for (const figure of [count, percent]) expect(figure).toHaveClass('text-[26px]', 'font-extrabold');
    expect(count.closest('.grid')).toBe(percent.closest('.grid'));
    expect(count.closest('.grid')).toHaveClass('grid-cols-2');
  });

  it('gives the count the whole width when no goal has a number to reach', () => {
    renderTile(tile({ furthest: null }));

    expect(within(region()).getByText('1 of 3').closest('.grid')).toHaveClass('grid-cols-1');
  });

  it('shows the furthest goal with its percent and its progress for screen readers', () => {
    renderTile(tile());

    expect(within(region()).getByText('Save $10k')).toBeInTheDocument();
    expect(within(region()).getByText('62%')).toHaveClass('num');
    expect(within(region()).getByText('$6,200 of $10,000')).toHaveClass('sr-only');
    const bar = within(region()).getByRole('progressbar', { name: 'Save $10k' });
    expect(bar).toHaveAttribute('aria-valuenow', '62');
    expect(bar).toHaveAttribute('aria-valuetext', '62%');
  });

  it('shows 110% with a full bar past the target', () => {
    renderTile(tile({ furthest: { ...SAVE, current: '11000.00', percent: 110 } }));

    expect(within(region()).getByText('110%')).toBeInTheDocument();
    expect(within(region()).getByRole('progressbar', { name: 'Save $10k' })).toHaveAttribute('aria-valuenow', '100');
  });

  it('says None yet for an empty week beside a month goal', () => {
    renderTile(tile({ done: 0, total: 0 }));

    expect(within(region()).getByText('None yet')).toBeInTheDocument();
    expect(within(region()).queryByRole('progressbar', { name: 'This week’s goals done' })).not.toBeInTheDocument();
    expect(within(region()).getByText('Save $10k')).toBeInTheDocument();
  });

  it('shows only this week’s count when no goal has a number to reach', () => {
    renderTile(tile({ done: 3, total: 3, furthest: null }));

    expect(within(region()).getByText('3 of 3')).toBeInTheDocument();
    expect(within(region()).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
  });

  it('says what to do when there are no goals at all', () => {
    renderTile(tile({ done: 0, total: 0, furthest: null }));

    expect(region()).toHaveTextContent('No goals for this week yet. Add one on the Goals page.');
    expect(within(region()).queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('truncates a 120-character title', () => {
    const title = 'Ş'.repeat(120);
    renderTile(tile({ furthest: { ...SAVE, title } }));

    expect(within(region()).getByText(title)).toHaveClass('truncate');
  });
});
