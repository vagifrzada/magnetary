import { expect, test } from '@playwright/test';
import { E2E_PASSWORD } from './env';
import { expectPhoneLayout, goTo, resetDatabase, screenshots, whenStill } from './support';

test.beforeAll(() => resetDatabase());

/** The month the app calls this one: Baku's, as the web app hard-codes it. */
const thisMonth = new Date().toLocaleString('en-US', { month: 'long', timeZone: 'Asia/Baku' });

test('a fresh install on a phone: the password and the empty screens', async ({ page }, testInfo) => {
  const shot = screenshots(page, testInfo);
  const password = page.getByLabel('Password');
  const logIn = page.getByRole('button', { name: 'Log in' });
  // Several Analytics tiles say it; the category one stands for them all.
  const nothingSpent = page
    .getByRole('region', { name: 'Where it went' })
    .getByText(`Nothing spent in ${thisMonth} yet.`);

  await test.step('the app asks for the password first', async () => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);
    await expect(password).toBeFocused();
    await logIn.click();
    await expect(page.getByRole('alert')).toHaveText('Enter your password.');
    await password.fill('not-the-password');
    await logIn.click();
    await expect(page.getByRole('alert')).toHaveText('Wrong password. Try again.');
    await shot('setup-1-wrong-password');
    await expectPhoneLayout(page);
  });

  await test.step('the right password opens Home with nothing on it yet', async () => {
    await password.fill(E2E_PASSWORD);
    await logIn.click();
    await expect(page).not.toHaveURL(/\/login$/);
    await expect(page.getByRole('region', { name: 'Net worth' })).toContainText('$0.00');
    await expect(page.getByText('No wallets yet. Add one in Accounts.')).toBeVisible();
    await expect(page.getByText('Nothing on today’s list yet.')).toBeVisible();
    await expect(page.getByText('No to-dos yet. Add one on the Checklist page.')).toBeVisible();
    await expect(page.getByText('No note yet. Write one on the Checklist page.')).toBeVisible();
    await expect(page.getByText('No limits set. Add one in Settings.')).toBeVisible();
    await expect(page.getByText('No goals for this week yet. Add one on the Goals page.')).toBeVisible();
  });

  await test.step('quick add sends a first-timer to Accounts', async () => {
    await page.getByRole('button', { name: 'Add expense' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add expense' });
    await expect(sheet.getByText('Add an account first.')).toBeVisible();
    await whenStill(sheet);
    await shot('setup-2-quick-add-no-accounts');
    await expectPhoneLayout(page);
    await sheet.getByRole('link', { name: 'Go to Accounts' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByText('No accounts yet. Add your first bank account or cash.')).toBeVisible();
  });

  await test.step('transactions and spending start empty', async () => {
    await goTo(page, 'Transactions');
    await expect(page.getByText('No transactions this month. Add one with the button below.')).toBeVisible();
    await shot('setup-3-transactions-empty');
    await expectPhoneLayout(page);
    await goTo(page, 'Expenses');
    await page.getByRole('tab', { name: 'Analytics' }).click();
    await expect(nothingSpent).toBeVisible();
    await shot('setup-4-spending-empty');
    await expectPhoneLayout(page);
  });

  await test.step('the session outlives a reload', async () => {
    await page.reload();
    await expect(nothingSpent).toBeVisible();
    await expect(page).not.toHaveURL(/\/login$/);
  });
});
