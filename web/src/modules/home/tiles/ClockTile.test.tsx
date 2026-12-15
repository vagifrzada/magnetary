import { HOME_TILES } from '@magnetary/shared';
import { act, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clockTile } from './ClockTile';

function renderTile(timeZone = 'Asia/Baku') {
  const { Component } = clockTile;
  return render(
    <MemoryRouter>
      <Component data={{ timeZone }} currency="USD" today="2026-12-14" />
    </MemoryRouter>,
  );
}

const tile = () => screen.getByRole('region', { name: 'Clock' });

beforeEach(() => {
  vi.useFakeTimers();
  // 21:42:07 in Baku.
  vi.setSystemTime(new Date('2026-12-14T17:42:07.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('ClockTile', () => {
  it('is the wide Clock tile on Home', () => {
    expect(clockTile).toMatchObject({ id: HOME_TILES.clock, title: 'Clock', order: 22, size: 'wide' });
  });

  it('shows the 24-hour time, the seconds, the date and what is left of the day in the tile’s zone', () => {
    renderTile();

    expect(within(tile()).getByText('21:42')).toBeInTheDocument();
    expect(within(tile()).getByText('07')).toBeInTheDocument();
    expect(within(tile()).getByText('Monday')).toBeInTheDocument();
    expect(within(tile()).getByText('December 14')).toBeInTheDocument();
    expect(within(tile()).getByText('2 h 18 min left')).toBeInTheDocument();
    expect(tile()).not.toHaveTextContent(/AM|PM/);
  });

  it('shows another zone’s time and date when the server sends one', () => {
    renderTile('America/New_York');

    expect(within(tile()).getByText('12:42')).toBeInTheDocument();
    expect(within(tile()).getByText('December 14')).toBeInTheDocument();
  });

  it('ticks every second and rolls the minute, then the day, over', () => {
    renderTile();

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(within(tile()).getByText('08')).toBeInTheDocument();
    expect(within(tile()).getByText('21:42')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(52_000);
    });
    // The time line reads the hour and minute, then the seconds.
    expect(within(tile()).getByText('21:43').closest('p')).toHaveTextContent(/^21:4300$/);

    // 21:43:00 plus 2 h 16 min 59 s = 23:59:59, then one more second is midnight of the next day.
    act(() => {
      vi.advanceTimersByTime((2 * 3600 + 16 * 60 + 59) * 1000);
    });
    expect(within(tile()).getByText('23:59')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(within(tile()).getByText('00:00')).toBeInTheDocument();
    expect(within(tile()).getByText('Tuesday')).toBeInTheDocument();
    expect(within(tile()).getByText('24 h left')).toBeInTheDocument();
  });

  it('keeps its figures readable in privacy mode', () => {
    renderTile();

    expect(within(tile()).getByText('21:42').closest('p')).toHaveClass('num', 'num-public');
  });

  it('stops ticking when it leaves the page', () => {
    const { unmount } = renderTile();
    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });
});
