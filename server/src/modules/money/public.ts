// What other modules and the legacy server code may use from the money module.
export {
  activeAccountViews,
  deleteAccountRow,
  requireManualAccount,
  type AccountRow,
  type DbExecutor,
} from './accounts/service';
export { categoryIdByName, listCategoryViews } from './categories/service';
export { toCategoryView } from './categories/view';
export { RatesMissingError, type RateBook } from './fx/ratebook';
export { loadRateBook } from './fx/store';
export { netWorth } from './networth/compute';
export {
  insertTransaction,
  requireCategoryOfKind,
  requireOpenAccount,
  type NewTransaction,
} from './transactions/service';
export {
  billPaymentHistory,
  deleteMonthBillPayment,
  monthBillPayments,
  type BillPayment,
} from './transactions/billPayments';
export { accountNames, expensesBetween, incomeBetween, type ExpenseRow, type IncomeRow } from './transactions/reads';
