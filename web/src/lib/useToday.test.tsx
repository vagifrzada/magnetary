import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToday } from './useToday';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-08T19:59:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('useToday', () => {
  it('returns the Baku date and its label', () => {
    const { result } = renderHook(() => useToday());

    expect(result.current).toEqual({ date: '2026-12-08', label: 'Tue, Dec 8' });
  });

  it('moves to the next day when Baku midnight passes', () => {
    const { result } = renderHook(() => useToday());

    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(result.current.label).toBe('Tue, Dec 8');

    act(() => {
      vi.advanceTimersByTime(31_000);
    });
    expect(result.current).toEqual({ date: '2026-12-09', label: 'Wed, Dec 9' });
  });

  it('keeps rolling over on the following midnights', () => {
    const { result } = renderHook(() => useToday());

    act(() => {
      vi.advanceTimersByTime(2 * 24 * 60 * 60 * 1000);
    });

    expect(result.current.label).toBe('Thu, Dec 10');
  });

  it('refreshes when the page becomes visible after the clock moved on', () => {
    const { result } = renderHook(() => useToday());

    act(() => {
      vi.setSystemTime(new Date('2026-12-09T05:00:00Z'));
      setVisibility('visible');
    });

    expect(result.current.label).toBe('Wed, Dec 9');
  });

  it('ignores the page being hidden', () => {
    const { result } = renderHook(() => useToday());

    act(() => {
      vi.setSystemTime(new Date('2026-12-09T05:00:00Z'));
      setVisibility('hidden');
    });

    expect(result.current.label).toBe('Tue, Dec 8');
  });

  it('clears its timer and listener on unmount', () => {
    const removeListener = vi.spyOn(document, 'removeEventListener');
    const { unmount } = renderHook(() => useToday());
    expect(vi.getTimerCount()).toBe(1);

    unmount();

    expect(vi.getTimerCount()).toBe(0);
    expect(removeListener).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
  });
});
