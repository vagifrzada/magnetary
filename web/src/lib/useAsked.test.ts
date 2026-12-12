import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAsked } from './useAsked';

describe('useAsked', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('starts unasked, and stays asked until 3 seconds have passed', () => {
    const { result } = renderHook(() => useAsked());
    expect(result.current[0]).toBe(false);
    act(() => result.current[1](true));
    expect(result.current[0]).toBe(true);
    act(() => void vi.advanceTimersByTime(2999));
    expect(result.current[0]).toBe(true);
    act(() => void vi.advanceTimersByTime(1));
    expect(result.current[0]).toBe(false);
  });

  it('starts the 3 seconds again when asked again, and stops the clock when answered', () => {
    const { result } = renderHook(() => useAsked());
    act(() => result.current[1](true));
    act(() => void vi.advanceTimersByTime(2000));
    act(() => result.current[1](false));
    act(() => result.current[1](true));
    act(() => void vi.advanceTimersByTime(2000));
    expect(result.current[0]).toBe(true);
    act(() => void vi.advanceTimersByTime(1000));
    expect(result.current[0]).toBe(false);
  });
});
