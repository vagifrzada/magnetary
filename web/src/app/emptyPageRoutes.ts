import { jsonResponse, type Route } from '../test-utils';

/** What the accounts and settings pages ask for on load, answered with nothing, for tests of the shell around them. */
export function emptyAccountsAndSettingsRoutes(): Record<string, Route> {
  return {
    'GET /api/money/accounts?all=1&currency=USD': jsonResponse(200, []),
    'GET /api/money/accounts?all=1&currency=AZN': jsonResponse(200, []),
    'GET /api/crypto/wallets?currency=USD': jsonResponse(200, []),
    'GET /api/crypto/wallets?currency=AZN': jsonResponse(200, []),
    'GET /api/money/categories?all=1': jsonResponse(200, []),
    'GET /api/expenses/bills': jsonResponse(200, []),
  };
}

export const NO_ACCOUNTS = 'No accounts yet. Add your first bank account or cash.';
export const NO_CATEGORIES = 'No categories yet.';
export const NO_BILLS = 'No bills yet. Add the ones you pay every month.';
