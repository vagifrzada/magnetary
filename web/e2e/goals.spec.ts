import { expect, test } from '@playwright/test';
import { expectFocusInClear, expectPhoneLayout, goTo, logIn, resetDatabase, screenshots } from './support';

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

const SAVE = 'Şəki səfərinə qənaət';
const BOOKS = 'Oxu: “Əli və Nino”';
const RUN = 'Ağrısız qaçış';

test('adds, edits, updates and ticks goals', async ({ page }, testInfo) => {
  const shot = screenshots(page, testInfo);
  await logIn(page);
  await goTo(page, 'Goals');
  const row = (title: string) => page.getByRole('listitem').filter({ hasText: title });

  async function addGoal(fields: { title: string; target?: string; unit?: string }) {
    await page.getByRole('button', { name: 'Add goal', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Add goal' });
    await sheet.getByLabel('Title').fill(fields.title);
    if (fields.target) await sheet.getByLabel('Target (optional)').fill(fields.target);
    if (fields.unit) await sheet.getByLabel('Unit (optional)').fill(fields.unit);
    await sheet.getByRole('button', { name: 'Add goal' }).click();
    await expect(page.getByText('Goal added')).toBeVisible();
    await expect(sheet).toBeHidden();
  }

  // 1. A numeric goal, typed with a space.
  await addGoal({ title: SAVE, target: '2 500', unit: '$' });
  await expect(row(SAVE).getByText('$0 of $2,500')).toBeVisible();
  await expect(row(SAVE).getByText('0%')).toBeVisible();

  // 2. Another numeric goal and a plain one.
  await addGoal({ title: BOOKS, target: '4', unit: 'books' });
  await addGoal({ title: RUN });

  // 3. Numbers the form refuses.
  await page.getByRole('button', { name: 'Add goal', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Add goal' });
  await sheet.getByLabel('Title').fill('Refused');
  for (const [typed, message] of [
    ['-5', 'Use a number of 0 or more.'],
    ['1234567890', 'Use a number under 1,000,000,000.'],
    ['1.234', 'Enter a number like 2500 or 12.5.'],
  ] as const) {
    await sheet.getByLabel('Target (optional)').fill(typed);
    await sheet.getByRole('button', { name: 'Add goal' }).click();
    await expect(sheet.getByText(message)).toBeVisible();
  }
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toBeHidden();

  // 4. Update progress with a decimal comma.
  await page.getByRole('button', { name: new RegExp(`^Update progress for ${SAVE}`) }).click();
  const progress = page.getByRole('dialog', { name: 'Update progress' });
  await progress.getByLabel('So far').fill('1240,5');
  await progress.getByRole('button', { name: 'Update progress' }).click();
  await expect(page.getByText('Progress updated')).toBeVisible();
  await expect(row(SAVE).getByText('$1,240.50 of $2,500')).toBeVisible();
  await expect(row(SAVE).getByText('49%')).toBeVisible();

  // 5. Reaching the target ticks the goal.
  await page.getByRole('button', { name: new RegExp(`^Update progress for ${BOOKS}`) }).click();
  await progress.getByLabel('So far').fill('4');
  await progress.getByRole('button', { name: 'Update progress' }).click();
  await expect(page.getByRole('checkbox', { name: BOOKS })).toBeChecked();
  await expect(row(BOOKS).getByText('4 of 4 books')).toBeVisible();

  // 6. Tick the plain goal, then rename it.
  await page.getByRole('checkbox', { name: RUN }).click();
  await expect(page.getByRole('checkbox', { name: RUN })).toBeChecked();
  await page.getByRole('button', { name: `Edit ${RUN}` }).click();
  const edit = page.getByRole('dialog', { name: 'Edit goal' });
  await edit.getByLabel('Title').fill(`${RUN}, 5 km`);
  await edit.getByRole('button', { name: 'Save goal' }).click();
  await expect(page.getByText('Goal saved')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: `${RUN}, 5 km` })).toBeChecked();

  // 7. A reload keeps all of it.
  await page.reload();
  await expect(row(SAVE).getByText('$1,240.50 of $2,500')).toBeVisible();
  await expect(row(SAVE).getByText('49%')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: BOOKS })).toBeChecked();
  await expect(row(BOOKS).getByText('4 of 4 books')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: `${RUN}, 5 km` })).toBeChecked();

  // 8. The title field is clear of the bars, and the page and its sheet look right.
  await shot('goals-week');
  await page.getByRole('button', { name: 'Add goal', exact: true }).click();
  await expectFocusInClear(page.getByRole('dialog', { name: 'Add goal' }).getByLabel('Title'));
  await shot('goals-sheet');
  await page.getByRole('dialog', { name: 'Add goal' }).getByRole('button', { name: 'Close' }).click();
});

test('a long goal fits on a phone', async ({ page }) => {
  await logIn(page);
  await goTo(page, 'Goals');
  await page.getByRole('button', { name: 'Next week' }).click();

  const title = 'Şəkiyəqədərqaçış'.repeat(8).slice(0, 120);
  await page.getByRole('button', { name: 'Add goal', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Add goal' });
  await sheet.getByLabel('Title').fill(title);
  await sheet.getByLabel('Target (optional)').fill('999999999.99');
  await sheet.getByLabel('Unit (optional)').fill('kilometrlər');
  await sheet.getByRole('button', { name: 'Add goal' }).click();
  await expect(page.getByText('Goal added')).toBeVisible();

  await expect(page.getByRole('checkbox', { name: title })).toBeVisible();
  await expectPhoneLayout(page);
  await page.getByRole('button', { name: 'Previous week' }).click();
});
