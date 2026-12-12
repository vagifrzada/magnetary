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
/** A title long enough to wrap over several lines, above a progress line. */
const LONG = 'Şəkiyəqədərqaçış'.repeat(8).slice(0, 120);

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

  await page.getByRole('button', { name: 'Add goal', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Add goal' });
  await sheet.getByLabel('Title').fill(LONG);
  await sheet.getByLabel('Target (optional)').fill('999999999.99');
  await sheet.getByLabel('Unit (optional)').fill('kilometrlər');
  await sheet.getByRole('button', { name: 'Add goal' }).click();
  await expect(page.getByText('Goal added')).toBeVisible();

  await expect(page.getByRole('checkbox', { name: LONG })).toBeVisible();
  await expectPhoneLayout(page);
  await page.getByRole('button', { name: 'Previous week' }).click();
});

test('reorders, moves, archives and restores goals', async ({ page, browserName }, testInfo) => {
  const shot = screenshots(page, testInfo);
  await logIn(page);
  await goTo(page, 'Goals');
  const row = (title: string) => page.getByRole('listitem').filter({ hasText: title });
  const toast = (text: string) => page.getByRole('status').filter({ hasText: text });
  const boxes = page.getByRole('checkbox');
  const RUN_5 = `${RUN}, 5 km`;
  await expect(boxes).toContainText([SAVE, BOOKS, RUN_5]);

  // 1. The Move buttons are for the keyboard: focus shows them, and a reload keeps the order.
  const moveDown = page.getByRole('group', { name: SAVE }).getByRole('button', { name: 'Move down' });
  await moveDown.focus();
  await moveDown.press('Enter');
  await expect(boxes).toContainText([BOOKS, SAVE, RUN_5]);
  await page.reload();
  await expect(boxes).toContainText([BOOKS, SAVE, RUN_5]);

  // 2. An unfinished goal moves to next week and says so.
  await page.getByRole('button', { name: `Edit ${SAVE}` }).click();
  await page.getByRole('dialog', { name: 'Edit goal' }).getByRole('button', { name: 'Move to next week' }).click();
  await expect(toast('Moved to next week')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Edit goal' })).toBeHidden();
  await expect(row(SAVE).getByText('Moved to next week')).toBeVisible();

  // 3. Next week holds the copy, with the progress it had.
  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(row(SAVE).getByText('From last week')).toBeVisible();
  await expect(row(SAVE).getByText('$1,240.50 of $2,500')).toBeVisible();
  // Tabbing on from the long goal's progress line shows its Move group on the first line, clear of the progress.
  const moves = page.getByRole('group', { name: LONG });
  const progressLine = page.getByRole('button', { name: `Update progress for ${LONG}:` });
  await progressLine.focus();
  // Safari, and so WebKit, tabs to buttons only with Option held.
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
  await expect(moves.getByRole('button', { name: 'Move down' })).toBeFocused();
  await expect(moves).toHaveCSS('clip-path', 'none');
  const group = (await moves.boundingBox())!;
  const progress = (await progressLine.boundingBox())!;
  expect(group.y + group.height).toBeLessThanOrEqual(progress.y);
  const fits = () => document.documentElement.scrollWidth <= document.documentElement.clientWidth;
  expect(await page.evaluate(fits)).toBe(true);
  await shot('goals-move-focused');
  await page.getByRole('button', { name: 'Previous week' }).click();

  // 4. Archiving the first goal takes it out of the list.
  await page.getByRole('button', { name: `Edit ${BOOKS}` }).click();
  await page.getByRole('dialog', { name: 'Edit goal' }).getByRole('button', { name: 'Archive goal' }).click();
  await expect(toast('Goal archived')).toBeVisible();
  await expect(boxes).toContainText([SAVE, RUN_5]);
  await expect(page.getByRole('checkbox', { name: BOOKS })).toBeHidden();

  // 5. Restoring puts it last.
  await page.getByRole('button', { name: 'Archived (1)' }).click();
  await page.getByRole('button', { name: `Restore ${BOOKS}` }).click();
  await expect(toast('Goal restored')).toBeVisible();
  await expect(boxes).toContainText([SAVE, RUN_5, BOOKS]);
  await expect(page.getByRole('button', { name: 'Archived (1)' })).toBeHidden();

  await shot('goals-moved');
});

test('shows this week on the Home tile', async ({ page }, testInfo) => {
  const shot = screenshots(page, testInfo);
  await logIn(page);
  await goTo(page, 'Goals');

  await page.getByRole('tab', { name: 'This month' }).click();
  await page.getByRole('button', { name: 'Add goal', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Add goal for this month' });
  await sheet.getByLabel('Title').fill('Save $10k');
  await sheet.getByLabel('Target (optional)').fill('10000');
  await sheet.getByLabel('Unit (optional)').fill('$');
  await sheet.getByLabel('So far').fill('6200');
  await sheet.getByRole('button', { name: 'Add goal' }).click();
  await expect(page.getByText('Goal added')).toBeVisible();

  await goTo(page, 'Home');
  const tile = page.getByRole('region', { name: 'Goals' });
  await expect(tile).toContainText('2 of 3');
  await expect(tile).toContainText('Save $10k');
  await expect(tile).toContainText('62%');
  await expectPhoneLayout(page);
  await tile.scrollIntoViewIfNeeded();
  await shot('goals-home-tile');

  await tile.click();
  await expect(page).toHaveURL(/\/goals$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Goals' })).toBeVisible();
});
