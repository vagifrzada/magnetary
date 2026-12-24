import { describe, expect, it } from 'vitest';
import {
  CHECKLIST_TILES,
  CRYPTO_TILES,
  EXPENSES_TILES,
  GOALS_TILES,
  HOME_TILES,
  MONEY_TILES,
  QUOTES_TILES,
  TILE_IDS,
  TRADING_TILES,
  WEATHER_TILES,
} from '../src/modules';

describe('tile ids', () => {
  it('lists every module’s tile ids once, kebab-case', () => {
    expect([...TILE_IDS].sort()).toEqual(
      [
        ...Object.values(MONEY_TILES),
        ...Object.values(CRYPTO_TILES),
        ...Object.values(CHECKLIST_TILES),
        ...Object.values(EXPENSES_TILES),
        ...Object.values(GOALS_TILES),
        ...Object.values(QUOTES_TILES),
        ...Object.values(HOME_TILES),
        ...Object.values(WEATHER_TILES),
        ...Object.values(TRADING_TILES),
      ].sort(),
    );
    expect(new Set(TILE_IDS).size).toBe(TILE_IDS.length);
    for (const id of TILE_IDS) expect(id).toMatch(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/);
  });

  it('names the checklist tiles', () => {
    expect(CHECKLIST_TILES).toEqual({
      greeting: 'checklist-greeting',
      today: 'checklist-today',
      note: 'checklist-note',
      streak: 'checklist-streak',
    });
  });

  it('names the net worth and crypto tiles', () => {
    expect(MONEY_TILES.netWorth).toBe('money-net-worth');
    expect(CRYPTO_TILES.wallets).toBe('crypto-wallets');
  });

  it('names the expenses tiles', () => {
    expect(EXPENSES_TILES).toEqual({ bills: 'expenses-bills', pace: 'expenses-pace', spent: 'expenses-spent' });
  });

  it('names the goals tile', () => {
    expect(GOALS_TILES).toEqual({ week: 'goals-week' });
  });
});

describe('quotes', () => {
  it('names the quote tile', () => {
    expect(QUOTES_TILES).toEqual({ today: 'quotes-today' });
  });
});
