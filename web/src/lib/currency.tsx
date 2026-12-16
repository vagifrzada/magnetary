import { DISPLAY_CURRENCIES, type DisplayCurrency } from '@magnetary/shared';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { readStorage, writeStorage } from './storage';

export const CURRENCY_STORAGE_KEY = 'magnetary.currency';

type CurrencyContextValue = {
  currency: DisplayCurrency;
  setCurrency: (currency: DisplayCurrency) => void;
};

const CurrencyContext = createContext<CurrencyContextValue | null>(null);

function readCurrency(): DisplayCurrency {
  const stored = readStorage(CURRENCY_STORAGE_KEY);
  return DISPLAY_CURRENCIES.find((currency) => currency === stored) ?? 'USD';
}

type CurrencyProviderProps = {
  children: ReactNode;
  /** The currency to start in (the person's saved one); this browser's own choice when left out. */
  initial?: DisplayCurrency;
  /** Told of every change, to save it with the person's settings. */
  onChange?: (currency: DisplayCurrency) => void;
};

export function CurrencyProvider({ children, initial, onChange }: CurrencyProviderProps) {
  const [currency, setCurrencyState] = useState(() => initial ?? readCurrency());

  function setCurrency(next: DisplayCurrency) {
    setCurrencyState(next);
    writeStorage(CURRENCY_STORAGE_KEY, next);
    onChange?.(next);
  }

  return <CurrencyContext value={{ currency, setCurrency }}>{children}</CurrencyContext>;
}

export function useCurrency(): CurrencyContextValue {
  const value = useContext(CurrencyContext);
  if (value === null) throw new Error('useCurrency must be used inside CurrencyProvider');
  return value;
}
