import { expect, test } from '@playwright/test';
import { expectPhoneLayout, goTo, logIn, resetDatabase, screenshots } from './support';

// Later tests build on the data these leave, so they run in order.
test.describe.configure({ mode: 'serial' });
test.beforeAll(() => resetDatabase());

test('finds Goals in the nav and walks its periods', async ({ page }, testInfo) => {
  const shot = screenshots(page, testInfo);
  await logIn(page);
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('link')).toHaveText(['Home', 'Expenses', 'Checklist', 'Goals']);
  await expect(nav.getByRole('button', { name: 'More' })).toBeVisible();

  await goTo(page, 'Goals');
  await expect(page.getByRole('heading', { level: 1, name: 'Goals' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'This week' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('No goals for this week yet. Add the first one.')).toBeVisible();

  await page.getByRole('button', { name: 'Previous week' }).click();
  await expect(page.getByText('No goals were set for that week.')).toBeVisible();

  await page.getByRole('tab', { name: 'This month' }).click();
  await expect(page.getByText('No goals for this month yet. Add the first one.')).toBeVisible();

  await page.getByRole('tab', { name: 'This year' }).click();
  await page.getByRole('button', { name: 'Previous year' }).click();
  await expect(page.getByText('No goals were set for that year.')).toBeVisible();

  await expectPhoneLayout(page);
  await shot('goals-empty');
});
