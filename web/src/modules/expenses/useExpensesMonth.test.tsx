import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOW } from './monthFixtures';
import { useExpensesMonth } from './useExpensesMonth';

// "Now" is Tuesday 2026-12-08 in Baku.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

function setup(entry: string) {
  const place = { search: '', entries: 0 };
  function Spy() {
    const location = useLocation();
    place.search = location.search;
    return null;
  }
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[entry]}>
      {children}
      <Spy />
    </MemoryRouter>
  );
  return { ...renderHook(() => useExpensesMonth(), { wrapper }), place };
}

describe('useExpensesMonth', () => {
  it('opens on this month and keeps another in ?month=, dropping it again on this month', () => {
    const { result, place } = setup('/expenses');
    expect(result.current).toMatchObject({ month: '2026-12', today: '2026-12-08', state: 'current' });

    act(() => result.current.setMonth('2026-11'));

    expect(result.current).toMatchObject({ month: '2026-11', state: 'past' });
    expect(place.search).toBe('?month=2026-11');

    act(() => result.current.setMonth('2027-01'));

    expect(result.current).toMatchObject({ month: '2027-01', state: 'future' });

    act(() => result.current.setMonth('2026-12'));

    expect(result.current).toMatchObject({ month: '2026-12', state: 'current' });
    expect(place.search).toBe('');
  });

  it('drops the day and the expense with the month, and keeps the other filters', () => {
    const { result, place } = setup('/expenses?month=2026-11&day=2026-11-05&tx=tx-1&category=cat-food&type=bill');

    act(() => result.current.setMonth('2026-10'));

    expect(place.search).toBe('?month=2026-10&category=cat-food&type=bill');

    act(() => result.current.setMonth('2026-12'));

    expect(place.search).toBe('?category=cat-food&type=bill');
  });

  it.each(['?month=2026-13', '?month=2026-1', '?month=soon', '?month='])('shows this month for %s', (search) => {
    const { result } = setup(`/expenses${search}`);

    expect(result.current).toMatchObject({ month: '2026-12', state: 'current' });
  });

  it('keeps the tab when the month changes', () => {
    const { result, place } = setup('/expenses?tab=analytics');

    act(() => result.current.setMonth('2026-10'));

    expect(place.search).toBe('?tab=analytics&month=2026-10');

    act(() => result.current.setMonth('2026-12'));

    expect(place.search).toBe('?tab=analytics');
  });
});
