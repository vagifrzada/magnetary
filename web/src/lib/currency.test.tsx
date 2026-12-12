import { render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CurrencyProvider, useCurrency } from './currency';

const wrapper = ({ children }: { children: ReactNode }) => (
  <CurrencyProvider>{children}</CurrencyProvider>
);

function Probe() {
  const { currency, setCurrency } = useCurrency();
  return <button onClick={() => setCurrency('AZN')}>{currency}</button>;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('currency', () => {
  it('defaults to USD', () => {
    const { result } = renderHook(() => useCurrency(), { wrapper });

    expect(result.current.currency).toBe('USD');
  });

  it('stores the chosen currency in localStorage', async () => {
    render(<Probe />, { wrapper });

    await userEvent.click(screen.getByRole('button', { name: 'USD' }));

    expect(screen.getByRole('button', { name: 'AZN' })).toBeInTheDocument();
    expect(window.localStorage.getItem('magnetary.currency')).toBe('AZN');
  });

  it('reads the stored currency back after a remount', () => {
    window.localStorage.setItem('magnetary.currency', 'AZN');

    const { result } = renderHook(() => useCurrency(), { wrapper });

    expect(result.current.currency).toBe('AZN');
  });

  it('falls back to USD when the stored value is not a display currency', () => {
    window.localStorage.setItem('magnetary.currency', 'EUR');

    const { result } = renderHook(() => useCurrency(), { wrapper });

    expect(result.current.currency).toBe('USD');
  });

  it('still switches when localStorage is unavailable', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage disabled');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage disabled');
    });
    render(<Probe />, { wrapper });

    await userEvent.click(screen.getByRole('button', { name: 'USD' }));

    expect(screen.getByRole('button', { name: 'AZN' })).toBeInTheDocument();
  });

  it('throws when used outside the provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => renderHook(() => useCurrency())).toThrow(
      'useCurrency must be used inside CurrencyProvider',
    );
  });
});
