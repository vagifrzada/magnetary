import { monthOf, monthsBack } from '@magnetary/shared';
import type { Preload } from '../types';
import { accountsListQuery } from './accounts/hooks';
import { accountsQuery, allAccountsQuery, allCategoriesQuery, categoriesQuery, tagsQuery } from './hooks';
import { accountTransactionsQuery, transactionsQuery } from './transactions/hooks';

/** The accounts with their pages, the categories and tags, and three months of transactions. */
export const preload: Preload = async ({ client, currency, today }) => {
  const accounts = await client.fetchQuery(accountsQuery());
  return [
    accountsListQuery(currency),
    allAccountsQuery(),
    categoriesQuery(),
    allCategoriesQuery(),
    tagsQuery(),
    ...monthsBack(monthOf(today), 3).flatMap((month) => [
      transactionsQuery({ month, kind: 'expense' }, currency),
      transactionsQuery({ month }, currency),
    ]),
    ...accounts.map((account) => accountTransactionsQuery(account.id)),
  ];
};
