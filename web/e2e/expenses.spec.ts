import { expect, test, type Page } from '@playwright/test';
import { expectPhoneLayout, goTo, logIn, resetDatabase, screenshots, whenStill } from './support';

test.describe.configure({ mode: 'serial' });
test.beforeAll(() => resetDatabase());

/** Today in Baku, which is the day the app and the server both call today. */
function bakuToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baku' }).format(new Date());
}

function shiftDays(date: string, days: number): string {
  const moved = new Date(`${date}T00:00:00Z`);
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, 10);
}

/** The month `by` months from `month` ('YYYY-MM'), which may be negative. */
function shiftMonth(month: string, by: number): string {
  const moved = new Date(`${month}-01T00:00:00Z`);
  moved.setUTCMonth(moved.getUTCMonth() + by);
  return moved.toISOString().slice(0, 7);
}

const monthName = (month: string) =>
  new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));
const monthYear = (month: string) =>
  new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${month}-01T00:00:00Z`),
  );
const dayLabel = (date: string) =>
  new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`),
  );

const TODAY = bakuToday();
const MONTH = TODAY.slice(0, 7);
const NEXT_MONTH = shiftMonth(MONTH, 1);
const LAST_MONTH = shiftMonth(MONTH, -1);
const DAY_OF_MONTH = Number(TODAY.slice(8));
/** What a switch that is turned on today says about when it starts: next month's 1st, or tomorrow when that is it. */
const STARTS =
  `${NEXT_MONTH}-01` === shiftDays(TODAY, 1) ? 'Starts tomorrow' : `Starts ${dayLabel(`${NEXT_MONTH}-01`)}`;

const LONG_NAME = 'A bill with a very long name that keeps going and going on 1';
const HUGE = '1234567.89';

const toast = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });
const row = (page: Page, name: string) => page.getByRole('checkbox', { name, exact: true });

async function openExpenses(page: Page): Promise<void> {
  await logIn(page);
  await goTo(page, 'Expenses');
  await expect(page.getByRole('heading', { level: 1, name: 'Expenses' })).toBeAttached();
}

/** Adds an expense in AZN from Kapital AZN through the Add expense button; `date` goes under More. */
async function addExpense(page: Page, amount: string, category: string, date?: string): Promise<void> {
  await page.getByRole('button', { name: 'Add expense' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add expense' });
  await sheet.getByLabel('Amount').fill(amount);
  await sheet.getByText(category, { exact: true }).click();
  await sheet.getByLabel('Paid from').selectOption({ label: 'Kapital AZN' });
  if (date !== undefined) {
    await sheet.getByRole('button', { name: 'More', exact: true }).click();
    await sheet.getByLabel('Date').fill(date);
  }
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(toast(page, 'Expense added')).toBeVisible();
  await expect(sheet).toBeHidden();
}

test('add the bill Rent, open it and switch it off and on', async ({ page }, testInfo) => {
  const shot = screenshots(page, testInfo);
  await logIn(page);

  await test.step('create the account the bills are paid from', async () => {
    await goTo(page, 'Accounts');
    await page.getByRole('button', { name: 'New account' }).click();
    const sheet = page.getByRole('dialog', { name: 'New account' });
    await sheet.getByLabel('Name').fill('Kapital AZN');
    await sheet.getByLabel('Currency').selectOption('AZN');
    await sheet.getByLabel('Opening balance').fill('5000.00');
    await sheet.getByRole('button', { name: 'Add account' }).click();
    await expect(toast(page, 'Account added')).toBeVisible();
    await expect(sheet).toBeHidden();
  });

  await test.step('add Rent, 800 AZN, monthly on the 1st', async () => {
    await goTo(page, 'Expenses');
    await page.getByRole('link', { name: 'All bills' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Bills' })).toBeAttached();
    await page.getByRole('button', { name: 'Add bill' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add bill' });
    await sheet.getByLabel('Name').fill('Rent');
    await sheet.getByLabel('Amount').fill('800');
    await sheet.getByLabel('Currency', { exact: true }).selectOption('AZN');
    await sheet.getByLabel('Category').selectOption({ label: 'Housing & utilities' });
    await expect(sheet.getByRole('radio', { name: 'Monthly' })).toBeChecked();
    await sheet.getByLabel('Due day').fill('1');
    await whenStill(sheet);
    await expectPhoneLayout(page);
    await sheet.getByRole('button', { name: 'Add bill' }).click();
    await expect(toast(page, 'Bill added')).toBeVisible();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('listitem', { name: 'Rent' })).toContainText('Monthly on the 1st');
    await shot('bills');
    await expectPhoneLayout(page);
  });

  await test.step('open Rent and switch it off and on', async () => {
    await page.getByRole('listitem', { name: 'Rent' }).getByRole('link').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Rent' })).toBeAttached();
    const rentSwitch = page.getByRole('switch', { name: 'Fills monthly bills' });
    await expect(rentSwitch).toBeChecked();
    await shot('bill');
    await expectPhoneLayout(page);

    // The switch itself is visually hidden; its label is what a thumb hits.
    await page.getByText('Fills monthly bills', { exact: true }).click();
    await expect(toast(page, 'Bill switched off.')).toBeVisible();
    await expect(rentSwitch).not.toBeChecked();
    await expectPhoneLayout(page);

    await page.getByText('Fills monthly bills', { exact: true }).click();
    await expect(toast(page, `Bill switched on. ${STARTS}.`)).toBeVisible();
    await expect(rentSwitch).toBeChecked();
    await expectPhoneLayout(page);
  });
});

test('pay Rent from this month’s list and see Home count it', async ({ page }) => {
  await openExpenses(page);

  await expect(page.getByRole('region', { name: `${monthName(MONTH)} bills` })).toContainText('0 of 3 paid');
  for (const name of ['Claude', 'Rent', 'Spotify']) await expect(row(page, name)).toBeVisible();
  await expectPhoneLayout(page);

  await row(page, 'Rent').click();
  const sheet = page.getByRole('dialog', { name: 'Rent' });
  await whenStill(sheet);
  await expectPhoneLayout(page);
  await sheet.getByRole('button', { name: 'Mark paid' }).click();
  await expect(toast(page, 'Marked paid')).toBeVisible();
  await expect(sheet).toBeHidden();
  await expect(row(page, 'Rent')).toHaveAttribute('aria-checked', 'true');
  await expectPhoneLayout(page);

  await goTo(page, 'Home');
  await expect(page.getByRole('region', { name: /^Monthly bills/ })).toContainText('1 of 3 paid');
  await expectPhoneLayout(page);
});

test('add a one-off bill to this month', async ({ page }) => {
  await openExpenses(page);

  await page.getByRole('button', { name: `Add a bill for ${monthName(MONTH)}` }).click();
  const sheet = page.getByRole('dialog', { name: `Add a bill for ${monthName(MONTH)}` });
  await sheet.getByLabel('Name').fill('Plumber');
  await sheet.getByLabel('Amount').fill('60');
  await sheet.getByLabel('Category').selectOption({ label: 'Housing & utilities' });
  await sheet.getByLabel('Due date').fill(`${MONTH}-20`);
  await whenStill(sheet);
  await expectPhoneLayout(page);
  await sheet.getByRole('button', { name: 'Add bill' }).click();
  await expect(toast(page, `Bill added to ${monthName(MONTH)}`)).toBeVisible();
  await expect(sheet).toBeHidden();
  await expect(row(page, 'Plumber')).toHaveAccessibleDescription(/One-off/);
  await expectPhoneLayout(page);
});

test('remove Spotify from this month with two taps, and see it preview next month', async ({ page }) => {
  await openExpenses(page);

  await page.getByRole('button', { name: `Remove Spotify from ${monthName(MONTH)}`, exact: true }).click();
  await page.getByRole('button', { name: 'Tap again to remove Spotify', exact: true }).click();
  await expect(toast(page, `Removed from ${monthName(MONTH)}`)).toBeVisible();
  await expect(row(page, 'Spotify')).toHaveCount(0);

  await page.reload();
  await expect(row(page, 'Claude')).toBeVisible();
  await expect(row(page, 'Spotify')).toHaveCount(0);
  await expectPhoneLayout(page);

  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(page).toHaveURL(new RegExp(`month=${NEXT_MONTH}$`));
  await expect(row(page, 'Spotify')).toHaveAccessibleDescription(/Preview/);
  await expectPhoneLayout(page);
});

test('see next month as a preview and store it by paying Claude early', async ({ page }) => {
  await openExpenses(page);

  await page.getByRole('button', { name: 'Next month' }).click();
  const list = page.getByRole('region', { name: `${monthName(NEXT_MONTH)} bills` });
  await expect(list.getByText(`Preview: these bills join ${monthName(NEXT_MONTH)} when it starts.`)).toBeVisible();
  for (const name of ['Claude', 'Rent', 'Spotify'])
    await expect(row(page, name)).toHaveAccessibleDescription(/Preview/);
  await expect(row(page, 'Plumber')).toHaveCount(0);
  await expectPhoneLayout(page);

  await row(page, 'Claude').click();
  const sheet = page.getByRole('dialog', { name: 'Claude' });
  await whenStill(sheet);
  await expectPhoneLayout(page);
  await sheet.getByRole('button', { name: 'Mark paid' }).click();
  await expect(toast(page, 'Marked paid')).toBeVisible();
  await expect(sheet).toBeHidden();

  await page.reload();
  await expect(row(page, 'Claude')).toHaveAttribute('aria-checked', 'true');
  await expect(list.getByText('Preview', { exact: true })).toHaveCount(0);
  await expect(page.getByText(/^Preview: /)).toHaveCount(0);
  await expectPhoneLayout(page);
});

test('write a markdown note for the month and read it on Preview', async ({ page }) => {
  await openExpenses(page);

  const note = page.getByRole('textbox', { name: 'Note' });
  const saved = page.waitForResponse(
    (response) => response.url().includes('/note') && response.request().method() === 'PUT',
  );
  await note.fill('**Rent** goes up in January');
  await saved;

  await page.getByRole('tab', { name: 'Preview' }).click();
  await expect(page.locator('[data-markdown] strong', { hasText: 'Rent' })).toBeVisible();
  await expectPhoneLayout(page);
});

test('read where the month went on Analytics, in the past and in AZN', async ({ page }, testInfo) => {
  const shot = screenshots(page, testInfo);
  await openExpenses(page);

  // Last month needs some spending for this month to be compared with by the same day.
  await addExpense(page, '200', 'Groceries', `${LAST_MONTH}-01`);

  await page.getByRole('tab', { name: 'Analytics' }).click();
  const region = (name: string) => page.getByRole('region', { name, exact: true });
  const spent = region('Spent so far');
  await expect(spent).toBeVisible();
  await expect(spent).toContainText(/\$[\d,]+\.\d{2}/);
  await expect(spent).toContainText(/\d+% more than by /);
  const table = page.getByRole('table', { name: `Spending pace, ${monthYear(MONTH)}` });
  await expect(
    table
      .locator('tbody tr')
      .nth(DAY_OF_MONTH - 1)
      .getByRole('cell')
      .first(),
  ).toHaveText(/^\$/);

  const categories = region('Where it went').getByRole('list', { name: 'Spending by category' });
  await expect(categories).toContainText('Housing & utilities');
  await expect(categories).toContainText('Subscriptions');
  await expect(region('Last six months')).toContainText(`${monthName(MONTH)} was your most expensive month`);
  await expect(region('Day by day')).toContainText('cost you the most');
  await expect(region('Bills against everyday spending')).toContainText('Monthly bills');
  await expect(region('Bills against everyday spending')).toContainText('Everything else');
  // Income is shown for the three months before this one, so the last of them is last month.
  await expect(region('Income against spending')).toContainText(`No income recorded in ${monthName(LAST_MONTH)}.`);
  await expect(region('Biggest this month').getByRole('listitem').first()).toBeVisible();
  await expectPhoneLayout(page);
  await shot('analytics', { fullPage: true });

  // Last month: a whole month, so nothing is projected.
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(region(`Spent in ${monthName(LAST_MONTH)}`)).toContainText(/\$[\d,]+\.\d{2}/);
  await expect(page.getByText(/At this pace/)).toHaveCount(0);
  await expect(page.locator('[data-bar="projection"]')).toHaveCount(0);
  await expectPhoneLayout(page);

  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(spent).toBeVisible();
  await page.getByRole('group', { name: 'Display currency' }).getByRole('button', { name: 'AZN' }).click();
  for (const name of ['Spent so far', 'Where it went', 'Bills against everyday spending', 'Biggest this month']) {
    await expect(region(name)).toContainText('₼');
    await expect(region(name)).not.toContainText('$');
  }
  await expectPhoneLayout(page);
});

test('long names and 1,234,567.89 ₼ stay on the screen', async ({ page }, testInfo) => {
  expect(LONG_NAME).toHaveLength(60);
  const shot = screenshots(page, testInfo);
  await openExpenses(page);
  await page.getByRole('group', { name: 'Display currency' }).getByRole('button', { name: 'AZN' }).click();

  await test.step('add a bill with a 60-character name and an expense of 1,234,567.89 ₼', async () => {
    await page.getByRole('link', { name: 'All bills' }).click();
    await page.getByRole('button', { name: 'Add bill' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add bill' });
    await sheet.getByLabel('Name').fill(LONG_NAME);
    await sheet.getByLabel('Amount').fill(HUGE);
    await sheet.getByLabel('Currency', { exact: true }).selectOption('AZN');
    await sheet.getByLabel('Category').selectOption({ label: 'Housing & utilities' });
    await sheet.getByLabel('Due day').fill('15');
    await sheet.getByRole('button', { name: 'Add bill' }).click();
    await expect(toast(page, 'Bill added')).toBeVisible();
    await expect(sheet).toBeHidden();
    await addExpense(page, HUGE, 'Groceries');
  });

  await test.step('Bills', async () => {
    await expect(page.getByRole('listitem', { name: LONG_NAME })).toBeVisible();
    await expectPhoneLayout(page);
  });

  await test.step('Monthly bills', async () => {
    await goTo(page, 'Expenses');
    await expect(row(page, LONG_NAME)).toBeVisible();
    await expectPhoneLayout(page);
    await shot('expenses-long', { fullPage: true });
  });

  await test.step('Analytics', async () => {
    await page.getByRole('tab', { name: 'Analytics' }).click();
    await expect(page.getByRole('region', { name: 'Biggest this month', exact: true })).toContainText('1,234,567.89 ₼');
    await expectPhoneLayout(page);
  });

  await test.step('Home', async () => {
    await goTo(page, 'Home');
    await expect(page.getByRole('region', { name: /^Monthly bills/ })).toContainText(
      /\d{1,3}(,\d{3})+\.\d{2} ₼ still due/,
    );
    await expectPhoneLayout(page);
  });
});
