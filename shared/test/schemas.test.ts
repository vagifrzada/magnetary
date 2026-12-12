import { describe, expect, it } from 'vitest';
import { IsoDate, LoginBody, MoneyString, Month, PositiveMoneyString } from '../src/schemas';
import { HomeQuery } from '../src/modules/home';
import { DayItemCreate, DayItemPatch, NoteBody, ReorderBody } from '../src/modules/checklist';
import { BillCreate, BillMonthPay, BillPatch, BillPay, BillsQuery, ChecklistQuery, SpendingQuery } from '../src/modules/expenses';
import {
  AccountCreate,
  AccountPatch,
  CategoryCreate,
  CategoryPatch,
  CryptoMoveCreate,
  NetworthQuery,
  SetBalance,
  TransactionCreate,
  TransactionPatch,
  TransactionsQuery,
  TransferCreate,
} from '../src/modules/money';

const ok = (schema: { safeParse(value: unknown): { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;

const uuidA = '0b6f3a7e-2c4d-4e1f-9a8b-1c2d3e4f5a6b';
const uuidB = '6f1e2d3c-4b5a-4968-8776-655443322110';

describe('MoneyString', () => {
  it('accepts signed decimals with up to two places', () => {
    for (const good of ['12', '12.5', '12.50', '-3', '-0.07', '0']) expect(ok(MoneyString, good), good).toBe(true);
  });

  it('rejects more decimals, commas and exponents', () => {
    expect(MoneyString.safeParse('12.505').success).toBe(false);
    expect(MoneyString.safeParse('12,5').success).toBe(false);
    expect(MoneyString.safeParse('1e3').success).toBe(false);
    for (const bad of ['', '.5', '5.', '+5', ' 5', 12.5]) expect(ok(MoneyString, bad), String(bad)).toBe(false);
  });
});

describe('PositiveMoneyString', () => {
  it('accepts amounts above zero', () => {
    for (const good of ['0.01', '12', '12.50']) expect(ok(PositiveMoneyString, good), good).toBe(true);
  });

  it('rejects zero, negatives and malformed amounts', () => {
    for (const bad of ['0', '0.00', '-5', '12.505', '12,5']) expect(ok(PositiveMoneyString, bad), bad).toBe(false);
  });
});

describe('IsoDate', () => {
  it('accepts real YYYY-MM-DD dates only', () => {
    expect(ok(IsoDate, '2026-12-08')).toBe(true);
    expect(ok(IsoDate, '2028-02-29')).toBe(true);
    for (const bad of ['2026-02-30', '2026-13-01', '2026-12-8', '08.12.2026']) expect(ok(IsoDate, bad), bad).toBe(false);
  });
});

describe('Month', () => {
  it('accepts YYYY-MM with months 01 to 12', () => {
    expect(ok(Month, '2026-01')).toBe(true);
    expect(ok(Month, '2026-12')).toBe(true);
    expect(Month.safeParse('2026-13').success).toBe(false);
    for (const bad of ['2026-00', '2026-1', '2026-12-01']) expect(ok(Month, bad), bad).toBe(false);
  });
});

describe('LoginBody', () => {
  it('needs a non-empty password', () => {
    expect(ok(LoginBody, { password: 'secret' })).toBe(true);
    expect(ok(LoginBody, { password: '' })).toBe(false);
    expect(ok(LoginBody, {})).toBe(false);
  });
});

describe('AccountCreate', () => {
  const account = { name: 'Kapital AZN', type: 'bank', currency: 'AZN', openingBalance: '1500.00' };

  it('accepts a bank or cash account in a supported currency', () => {
    expect(ok(AccountCreate, account)).toBe(true);
    expect(ok(AccountCreate, { ...account, type: 'cash', openingBalance: '-20' })).toBe(true);
  });

  it('rejects unknown currencies, account types and empty names', () => {
    expect(ok(AccountCreate, { ...account, currency: 'XYZ' })).toBe(false);
    expect(ok(AccountCreate, { ...account, type: 'crypto' })).toBe(false);
    expect(ok(AccountCreate, { ...account, name: '' })).toBe(false);
  });

  it('patches the name or the archived flag', () => {
    expect(ok(AccountPatch, { archived: true })).toBe(true);
    expect(ok(AccountPatch, { name: 'Cash' })).toBe(true);
    expect(ok(AccountPatch, { archived: 'yes' })).toBe(false);
  });

  it('sets a balance at a date', () => {
    expect(ok(SetBalance, { balance: '1450.00', date: '2026-12-08' })).toBe(true);
    expect(ok(SetBalance, { balance: '-15', date: '2026-12-08' })).toBe(true);
    expect(ok(SetBalance, { balance: '1450.001', date: '2026-12-08' })).toBe(false);
  });
});

describe('CategoryCreate', () => {
  const category = { name: 'Groceries', kind: 'expense' };

  it('accepts a limit with its currency, or no limit at all', () => {
    expect(ok(CategoryCreate, { ...category, limitAmount: '500', limitCurrency: 'AZN' })).toBe(true);
    expect(ok(CategoryCreate, category)).toBe(true);
    expect(ok(CategoryCreate, { ...category, limitAmount: null, limitCurrency: null })).toBe(true);
  });

  it('rejects a limit amount without a currency and the other way round', () => {
    expect(ok(CategoryCreate, { ...category, limitAmount: '500' })).toBe(false);
    expect(ok(CategoryCreate, { ...category, limitCurrency: 'USD' })).toBe(false);
  });

  it('allows only USD or AZN limits, expense or income kinds and names up to 40 characters', () => {
    expect(ok(CategoryCreate, { ...category, limitAmount: '500', limitCurrency: 'EUR' })).toBe(false);
    expect(ok(CategoryCreate, { ...category, kind: 'system' })).toBe(false);
    expect(ok(CategoryCreate, { ...category, name: 'x'.repeat(41) })).toBe(false);
  });
});

describe('CategoryPatch', () => {
  it('sets or removes both limit fields together', () => {
    expect(ok(CategoryPatch, { limitAmount: '500.00', limitCurrency: 'USD' })).toBe(true);
    expect(ok(CategoryPatch, { limitAmount: null, limitCurrency: null })).toBe(true);
    expect(ok(CategoryPatch, { archived: true })).toBe(true);
  });

  it('rejects changing only one limit field', () => {
    expect(ok(CategoryPatch, { limitAmount: '500' })).toBe(false);
    expect(ok(CategoryPatch, { limitAmount: null })).toBe(false);
    expect(ok(CategoryPatch, { limitAmount: '500', limitCurrency: null })).toBe(false);
  });

  it('does not take a kind, so a category never changes between expense and income', () => {
    expect(ok(CategoryPatch, { kind: 'income' })).toBe(false);
    expect(ok(CategoryPatch, { kind: 'system' })).toBe(false);
    expect(ok(CategoryPatch, { name: 'Pets', archived: false })).toBe(true);
  });
});

describe('TransactionCreate', () => {
  const expense = { accountId: uuidA, kind: 'expense', amount: '12.50', categoryId: uuidB, date: '2026-12-08' };

  it('accepts an expense with an optional client id and note', () => {
    expect(ok(TransactionCreate, expense)).toBe(true);
    expect(ok(TransactionCreate, { ...expense, id: uuidA, note: 'Bazaar' })).toBe(true);
  });

  it('accepts both original fields together', () => {
    expect(ok(TransactionCreate, { ...expense, originalAmount: '10', originalCurrency: 'USD' })).toBe(true);
  });

  it('rejects only one original field', () => {
    expect(ok(TransactionCreate, { ...expense, originalAmount: '10' })).toBe(false);
    expect(ok(TransactionCreate, { ...expense, originalCurrency: 'USD' })).toBe(false);
  });

  it('accepts only positive amounts, expense or income, notes up to 500 characters and uuid ids', () => {
    expect(ok(TransactionCreate, { ...expense, amount: '-12.50' })).toBe(false);
    expect(ok(TransactionCreate, { ...expense, kind: 'transfer' })).toBe(false);
    expect(ok(TransactionCreate, { ...expense, note: 'x'.repeat(501) })).toBe(false);
    expect(ok(TransactionCreate, { ...expense, id: 'not-a-uuid' })).toBe(false);
  });
});

describe('TransactionPatch', () => {
  it('changes or clears both original fields together', () => {
    expect(ok(TransactionPatch, { originalAmount: '10', originalCurrency: 'USD' })).toBe(true);
    expect(ok(TransactionPatch, { originalAmount: null, originalCurrency: null })).toBe(true);
    expect(ok(TransactionPatch, { note: 'Fixed' })).toBe(true);
  });

  it('rejects changing only one original field', () => {
    expect(ok(TransactionPatch, { originalAmount: '10' })).toBe(false);
    expect(ok(TransactionPatch, { originalCurrency: null })).toBe(false);
  });
});

describe('TransferCreate', () => {
  const transfer = { fromAccountId: uuidA, toAccountId: uuidB, amountOut: '170', amountIn: '100', date: '2026-12-08' };

  it('moves money between two different accounts', () => {
    expect(ok(TransferCreate, transfer)).toBe(true);
  });

  it('takes an optional client id, which must be a uuid', () => {
    expect(ok(TransferCreate, { ...transfer, id: uuidB })).toBe(true);
    expect(ok(TransferCreate, { ...transfer, id: 'not-a-uuid' })).toBe(false);
  });

  it('rejects a transfer to the same account', () => {
    const result = TransferCreate.safeParse({ ...transfer, toAccountId: uuidA });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual(['toAccountId']);
  });
});

describe('CryptoMoveCreate', () => {
  it('records money from or to crypto', () => {
    const move = { accountId: uuidA, direction: 'from_crypto', amount: '1690', date: '2026-12-08' };
    expect(ok(CryptoMoveCreate, move)).toBe(true);
    expect(ok(CryptoMoveCreate, { ...move, direction: 'to_crypto', note: 'To Phantom' })).toBe(true);
    expect(ok(CryptoMoveCreate, { ...move, direction: 'income' })).toBe(false);
  });

  it('takes an optional client id, which must be a uuid', () => {
    const move = { accountId: uuidA, direction: 'to_crypto', amount: '5', date: '2026-12-08' };
    expect(ok(CryptoMoveCreate, { ...move, id: uuidB })).toBe(true);
    expect(ok(CryptoMoveCreate, { ...move, id: 'nope' })).toBe(false);
  });
});

describe('day items and notes', () => {
  it('validates to-do text, patches, reorders and notes', () => {
    expect(ok(DayItemCreate, { text: 'Gym' })).toBe(true);
    expect(ok(DayItemCreate, { text: '' })).toBe(false);
    expect(ok(DayItemCreate, { text: 'x'.repeat(201) })).toBe(false);
    expect(ok(DayItemPatch, { done: true, on: '2026-12-08' })).toBe(true);
    expect(ok(DayItemPatch, { on: '2026-12-32' })).toBe(false);
    expect(ok(ReorderBody, { ids: [uuidA, uuidB] })).toBe(true);
    expect(ok(ReorderBody, { ids: ['a'] })).toBe(false);
    expect(ok(NoteBody, { body: '' })).toBe(true);
    expect(ok(NoteBody, { body: 'x'.repeat(5001) })).toBe(false);
  });
});

describe('BillCreate', () => {
  const bill = {
    name: 'Claude',
    amount: '100.00',
    currency: 'USD',
    categoryId: uuidA,
    schedule: { kind: 'monthly', day: 1 },
  };

  it('accepts a monthly schedule and a yearly one with its month', () => {
    expect(ok(BillCreate, bill)).toBe(true);
    expect(ok(BillCreate, { ...bill, accountId: null })).toBe(true);
    expect(ok(BillCreate, { ...bill, id: uuidB })).toBe(true);
    expect(ok(BillCreate, { ...bill, schedule: { kind: 'yearly', month: 3, day: 15 } })).toBe(true);
  });

  it('rejects a yearly schedule without a month and a monthly one with a month', () => {
    const result = BillCreate.safeParse({ ...bill, schedule: { kind: 'yearly', day: 1 } });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['schedule', 'month']);
    expect(ok(BillCreate, { ...bill, schedule: { kind: 'monthly', day: 1, month: 3 } })).toBe(false);
  });

  it('keeps the day within 1..31 and the month within 1..12', () => {
    expect(ok(BillCreate, { ...bill, schedule: { kind: 'monthly', day: 0 } })).toBe(false);
    expect(ok(BillCreate, { ...bill, schedule: { kind: 'monthly', day: 32 } })).toBe(false);
    expect(ok(BillCreate, { ...bill, schedule: { kind: 'monthly', day: 1.5 } })).toBe(false);
    expect(ok(BillCreate, { ...bill, schedule: { kind: 'yearly', month: 13, day: 1 } })).toBe(false);
  });

  it('refuses the old cadence and due day keys, an unknown key and an id that is not a uuid', () => {
    const { schedule: _schedule, ...rest } = bill;
    expect(ok(BillCreate, { ...rest, cadence: 'monthly', dueDay: 1 })).toBe(false);
    expect(ok(BillCreate, { ...bill, cadence: 'monthly' })).toBe(false);
    expect(ok(BillCreate, { ...bill, extra: 1 })).toBe(false);
    expect(ok(BillCreate, { ...bill, id: 'nope' })).toBe(false);
  });
});

describe('BillPatch', () => {
  it('accepts any of the fields alone, the switch and archiving included', () => {
    expect(ok(BillPatch, { schedule: { kind: 'yearly', month: 2, day: 28 } })).toBe(true);
    expect(ok(BillPatch, { on: false })).toBe(true);
    expect(ok(BillPatch, { archived: true })).toBe(true);
    expect(ok(BillPatch, { accountId: null })).toBe(true);
    expect(ok(BillPatch, {})).toBe(true);
  });

  it('refuses the old active flag, the old schedule keys and a malformed schedule', () => {
    expect(ok(BillPatch, { active: false })).toBe(false);
    expect(ok(BillPatch, { cadence: 'yearly', dueMonth: 2 })).toBe(false);
    expect(ok(BillPatch, { schedule: { kind: 'yearly', day: 1 } })).toBe(false);
    expect(ok(BillPatch, { on: 'yes' })).toBe(false);
  });
});

describe('BillsQuery', () => {
  it('takes all=1 or nothing', () => {
    expect(BillsQuery.parse({})).toEqual({});
    expect(BillsQuery.parse({ all: '1' })).toEqual({ all: '1' });
    expect(ok(BillsQuery, { all: '0' })).toBe(false);
  });
});

describe('BillPay', () => {
  it('needs the account, with an optional amount and date, and nothing else', () => {
    expect(ok(BillPay, { accountId: uuidA })).toBe(true);
    expect(ok(BillPay, { accountId: uuidA, amount: '170.00', date: '2026-12-01' })).toBe(true);
    expect(ok(BillPay, {})).toBe(false);
    expect(ok(BillPay, { accountId: uuidA, month: '2026-12' })).toBe(false);
  });
});

describe('BillMonthPay', () => {
  it('also needs the month', () => {
    expect(ok(BillMonthPay, { month: '2026-12', accountId: uuidA })).toBe(true);
    expect(ok(BillMonthPay, { month: '2026-12', accountId: uuidA, amount: '170.00', date: '2026-12-01' })).toBe(true);
    expect(ok(BillMonthPay, { month: '2026-13', accountId: uuidA })).toBe(false);
    expect(ok(BillMonthPay, { accountId: uuidA })).toBe(false);
  });
});

describe('query schemas', () => {
  it('filters transactions by optional month, account, category, kind and currency', () => {
    expect(TransactionsQuery.parse({})).toEqual({});
    const filters = { month: '2026-12', accountId: uuidA, categoryId: uuidB, kind: 'from_crypto', currency: 'AZN' };
    expect(ok(TransactionsQuery, filters)).toBe(true);
    expect(ok(TransactionsQuery, { kind: 'gift' })).toBe(false);
    expect(ok(TransactionsQuery, { currency: 'EUR' })).toBe(false);
  });

  it('needs a USD or AZN currency for Home', () => {
    expect(ok(HomeQuery, { currency: 'USD' })).toBe(true);
    expect(ok(HomeQuery, {})).toBe(false);
    expect(ok(HomeQuery, { currency: 'EUR' })).toBe(false);
  });

  it('defaults spending to 6 months and allows 1 to 24', () => {
    expect(SpendingQuery.parse({ currency: 'AZN' })).toEqual({ currency: 'AZN', months: 6 });
    expect(SpendingQuery.parse({ currency: 'AZN', months: '12' })).toEqual({ currency: 'AZN', months: 12 });
    for (const months of ['0', '25', '1.5', 'abc', '']) expect(ok(SpendingQuery, { currency: 'AZN', months }), months).toBe(false);
  });

  it('defaults net worth to 365 days and allows 1 to 730', () => {
    expect(NetworthQuery.parse({ currency: 'USD' })).toEqual({ currency: 'USD', days: 365 });
    expect(NetworthQuery.parse({ currency: 'USD', days: '730' })).toEqual({ currency: 'USD', days: 730 });
    expect(ok(NetworthQuery, { currency: 'USD', days: '731' })).toBe(false);
  });

  it('needs a month for the bills checklist', () => {
    expect(ok(ChecklistQuery, { month: '2026-12' })).toBe(true);
    expect(ok(ChecklistQuery, {})).toBe(false);
  });
});
