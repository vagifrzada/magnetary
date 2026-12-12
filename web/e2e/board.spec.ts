import { expect, test } from '@playwright/test';
import {
  expectFocusInClear,
  expectFocusRings,
  expectLastRowInClear,
  expectPhoneLayout,
  goTo,
  logIn,
  resetDatabase,
  screenshots,
  whenStill,
} from './support';

test.beforeAll(() => resetDatabase());

test('a first day on a phone', async ({ page }, testInfo) => {
  const shot = screenshots(page, testInfo);
  const toast = (text: string) => page.getByRole('status').filter({ hasText: text });
  const consoleProblems: string[] = [];

  await test.step('log in', async () => {
    await logIn(page);
    // From here on the console stays quiet (the 401 that sent us to the login page came before).
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') {
        consoleProblems.push(`${message.type()}: ${message.text()}`);
      }
    });
    page.on('pageerror', (error) => consoleProblems.push(`uncaught: ${error.message}`));
    await expect(page.getByRole('region', { name: 'Net worth' })).toContainText('$0.00');
    await shot('01-home-empty');
    await expectPhoneLayout(page);
  });

  await test.step('create Kapital AZN with 1500.00', async () => {
    await goTo(page, 'Accounts');
    await expect(
      page.getByText('No accounts yet. Add your first bank account or cash.'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'New account' }).click();
    const sheet = page.getByRole('dialog', { name: 'New account' });
    await sheet.getByLabel('Name').fill('Kapital AZN');
    await sheet.getByLabel('Currency').selectOption('AZN');
    await sheet.getByLabel('Opening balance').fill('1500.00');
    await whenStill(sheet);
    await shot('02-new-account-sheet');
    await expectPhoneLayout(page);
    await sheet.getByRole('button', { name: 'Add account' }).click();
    await expect(toast('Account added')).toBeVisible();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('listitem', { name: 'Kapital AZN' })).toContainText('1,500.00 ₼');
    await shot('03-accounts');
    await expectPhoneLayout(page);
  });

  await test.step('quick add an expense of 12,50 in Groceries paid from Kapital', async () => {
    await page.getByRole('button', { name: 'Add expense' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add expense' });
    await expect(sheet.getByLabel('Amount')).toBeFocused();
    await sheet.getByLabel('Amount').fill('12,50');
    await sheet.getByText('Groceries', { exact: true }).click();
    await expect(sheet.getByRole('radio', { name: 'Groceries' })).toBeChecked();
    await sheet.getByLabel('Paid from').selectOption({ label: 'Kapital AZN' });
    await whenStill(sheet);
    // Save stays on screen even when the sheet is taller than the phone.
    await expect(sheet.getByRole('button', { name: 'Save' })).toBeInViewport({ ratio: 1 });
    await shot('04-quick-add');
    await expectPhoneLayout(page);
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(toast('Expense added')).toBeVisible();
    await expect(sheet).toBeHidden();

    await goTo(page, 'Transactions');
    // The row also shows the amount in the display currency (USD) after the account's own.
    await expect(
      page.getByRole('button', { name: /^Groceries Kapital AZN -12\.50 ₼/ }),
    ).toBeVisible();
    await shot('05-transactions');
    await expectPhoneLayout(page);
  });

  await test.step('set a 500 AZN Groceries limit', async () => {
    await goTo(page, 'Settings');
    await page.getByRole('button', { name: 'Edit Groceries' }).click();
    const sheet = page.getByRole('dialog', { name: 'Edit category' });
    await sheet.getByLabel('Limit', { exact: true }).fill('500');
    await sheet.getByText('AZN', { exact: true }).click();
    await whenStill(sheet);
    await shot('06-limit-sheet');
    await expectPhoneLayout(page);
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(toast('Category saved')).toBeVisible();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('button', { name: 'Edit Groceries' })).toContainText(
      'Limit 500.00 ₼',
    );
  });

  await test.step('Home shows the Groceries limit on the Spent tile, with its bar labelled', async () => {
    await goTo(page, 'Home');
    const spent = page.getByRole('region', { name: /^Spent in / });
    await expect(spent.getByRole('progressbar', { name: 'Groceries 12.50 / 500.00 ₼' })).toBeVisible();
    await expect(spent.getByText('12.50 / 500.00 ₼')).toBeVisible();
    await shot('06b-home-spent');
    await expectPhoneLayout(page);
  });

  await test.step('add the to-do Gym on the checklist', async () => {
    await goTo(page, 'Checklist');
    const add = page.getByLabel('Add a to-do');
    await add.fill('Gym');
    await add.press('Enter');
    await expect(page.getByRole('checkbox', { name: 'Gym' })).toHaveAttribute('aria-checked', 'false');
    await expect(add).toHaveValue('');
    await add.blur();
  });

  await test.step('Add expense steps aside while a to-do or the note has focus', async () => {
    await page.evaluate(() => window.scrollTo(0, 0));
    const addExpense = page.getByRole('button', { name: 'Add expense' });
    await expect(addExpense).toBeVisible();
    for (const field of [page.getByLabel('Add a to-do'), page.getByRole('textbox', { name: 'Note' })]) {
      await field.focus();
      await expect(addExpense).toBeHidden();
      await field.blur();
      await expect(addExpense).toBeVisible();
    }
  });

  await test.step('add the to-do Ödəniş — Şəki and a note in Azerbaijani', async () => {
    const add = page.getByLabel('Add a to-do');
    await add.fill('Ödəniş — Şəki');
    await add.press('Enter');
    await expect(page.getByRole('checkbox', { name: 'Ödəniş — Şəki' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    await page.evaluate(() => window.scrollTo(0, 0));
    const note = page.getByRole('textbox', { name: 'Note' });
    await expectFocusInClear(note);
    await note.fill('Çay, şəkər, ğ, ı, ü');
    await shot('08-checklist-todos');
    await expectPhoneLayout(page);
  });

  await test.step('Home counts the two to-dos, ticks Gym on the Today tile and shows the note', async () => {
    await goTo(page, 'Home');
    const greeting = page.getByRole('region', { name: 'Greeting' });
    await expect(greeting).toContainText('Two things left today.');
    const today = page.getByRole('region', { name: /^Today, / });
    await expect(today).toHaveAccessibleName('Today, 0 of 2 done');
    await today.getByRole('checkbox', { name: 'Gym' }).click();
    await expect(today.getByRole('checkbox', { name: 'Gym' })).toHaveAttribute('aria-checked', 'true');
    await expect(greeting).toContainText('One thing left today.');
    await page.reload();
    await expect(greeting).toContainText('One thing left today.');
    await expect(page.getByRole('region', { name: 'Today, 1 of 2 done' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Today’s note' })).toContainText('Çay, şəkər, ğ, ı, ü');
    await shot('08b-home-today');
    await expectPhoneLayout(page);
  });

  await test.step('switch to AZN and see net worth end with ₼', async () => {
    await goTo(page, 'Home');
    const total = page.getByRole('region', { name: 'Net worth' }).locator('[aria-live]').first();
    await expect(total).toHaveAttribute('aria-label', '$875.00');
    await page
      .getByRole('group', { name: 'Display currency' })
      .getByRole('button', { name: 'AZN' })
      .click();
    await expect(total).toHaveAttribute('aria-label', '1,487.50 ₼');
    await expect(total.locator('[aria-hidden="true"]')).toHaveText(/₼$/);
    await shot('09-home-azn');
    await expectLastRowInClear(page, page.getByRole('region', { name: 'Crypto' }));
    await shot('10-home-azn-end');
    await expectFocusRings(page);
  });

  await test.step('set balance to 1400.00 and see an Unrecorded correction', async () => {
    await goTo(page, 'Accounts');
    await page.getByRole('button', { name: 'Set balance for Kapital AZN' }).click();
    const sheet = page.getByRole('dialog', { name: 'Set balance' });
    await sheet.getByLabel('Real balance').fill('1400.00');
    await expect(sheet.getByText('Records −87.50 ₼ as Unrecorded')).toBeVisible();
    await whenStill(sheet);
    await shot('11-set-balance');
    await expectPhoneLayout(page);
    await sheet.getByRole('button', { name: 'Set balance' }).click();
    await expect(toast('Balance set')).toBeVisible();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('listitem', { name: 'Kapital AZN' })).toContainText('1,400.00 ₼');

    await goTo(page, 'Transactions');
    await page.getByLabel('Category').selectOption({ label: 'Unrecorded' });
    await expect(
      page.getByRole('button', { name: 'Balance correction Kapital AZN -87.50 ₼' }),
    ).toBeVisible();
    await shot('12-unrecorded-correction');
    await expectPhoneLayout(page);
    await expectFocusRings(page);
  });

  // The rest walks every other screen on the phone for the design check.
  await test.step('move money between two accounts', async () => {
    await goTo(page, 'Accounts');
    await page.getByRole('button', { name: 'New account' }).click();
    const newAccount = page.getByRole('dialog', { name: 'New account' });
    await newAccount.getByLabel('Name').fill('Cash');
    await newAccount.getByText('Cash', { exact: true }).click();
    await newAccount.getByLabel('Currency').selectOption('AZN');
    await newAccount.getByRole('button', { name: 'Add account' }).click();
    await expect(newAccount).toBeHidden();

    await page.getByRole('button', { name: 'Move money' }).click();
    const sheet = page.getByRole('dialog', { name: 'Move money' });
    await sheet.getByLabel('From').selectOption({ label: 'Kapital AZN' });
    await sheet.getByLabel('To').selectOption({ label: 'Cash (AZN)' });
    await sheet.getByLabel('Amount').fill('40');
    await whenStill(sheet);
    // The active pill is painted edge to edge: not cut at its sides by the button's own padding.
    const pill = sheet.getByRole('tab', { selected: true });
    await expect(pill).toHaveCSS('background-clip', 'padding-box');
    await expect(pill).toHaveCSS('border-left-width', '0px');
    await expect(pill).toHaveCSS('border-right-width', '0px');
    await shot('13-move-money');
    await expectPhoneLayout(page);
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(toast('Transfer saved')).toBeVisible();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('listitem', { name: 'Cash' })).toContainText('40.00 ₼');
    await shot('14-accounts-two');
    await expectPhoneLayout(page);
    await expectFocusRings(page);
  });

  await test.step('open a bill on Expenses', async () => {
    await goTo(page, 'Expenses');
    await page.getByRole('link', { name: 'All bills' }).click();
    await page.getByRole('listitem', { name: 'Claude' }).getByRole('link').click();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Edit bill' });
    await whenStill(sheet);
    await shot('15-bill-sheet');
    await expectPhoneLayout(page);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await page.getByRole('link', { name: 'Bills', exact: true }).click();
    await expectLastRowInClear(page, page.getByRole('listitem', { name: 'Spotify' }));
    await shot('16-settings-end');
    await expectPhoneLayout(page);
    await expectFocusRings(page, 60);
  });

  await test.step('pay a bill on Expenses and see Home count it', async () => {
    await goTo(page, 'Home');
    const bills = page.getByRole('region', { name: /^Monthly bills/ });
    await expect(bills).toContainText('0 of 2 paid');
    await goTo(page, 'Expenses');
    await page.getByRole('checkbox', { name: 'Claude' }).click();
    const sheet = page.getByRole('dialog', { name: 'Claude' });
    await whenStill(sheet);
    await shot('17-pay-bill');
    await expectPhoneLayout(page);
    await sheet.getByRole('button', { name: 'Mark paid' }).click();
    await expect(toast('Marked paid')).toBeVisible();
    await expect(sheet).toBeHidden();

    await goTo(page, 'Home');
    await expect(bills).toContainText('1 of 2 paid');
    await shot('17b-home-bills');
    await expectPhoneLayout(page);
  });

  await test.step('look at today in the checklist', async () => {
    await goTo(page, 'Checklist');
    // Home also shows this to-do and a region named “Today’s note”, so wait until the Checklist page has replaced it.
    await expect(page.getByRole('heading', { level: 1, name: 'Checklist' })).toBeAttached();
    await expect(page.getByRole('checkbox', { name: 'Ödəniş — Şəki' })).toBeVisible();
    // A day that has a note opens on Preview.
    await page.getByRole('tab', { name: 'Write' }).click();
    await expect(page.getByRole('textbox', { name: 'Note' })).toHaveValue('Çay, şəkər, ğ, ı, ü');
    await expectFocusInClear(page.getByRole('textbox', { name: 'Note' }));
    await shot('18-days');
    await expectPhoneLayout(page);
    await expectFocusRings(page);
  });

  await test.step('keep the Move buttons out of sight until the keyboard reaches them', async () => {
    const moves = page.getByRole('group', { name: 'Gym' });
    await page.getByRole('textbox', { name: 'Note' }).focus();
    await expect(moves).toHaveCSS('clip-path', 'inset(50%)');
    await moves.getByRole('button', { name: 'Move down' }).focus();
    await expect(moves).toHaveCSS('clip-path', 'none');
    // Shown, the group sits beside the row's Delete button, not over it, and stays on the screen.
    const group = (await moves.boundingBox())!;
    const remove = (await page.getByRole('button', { name: 'Delete Gym' }).boundingBox())!;
    expect(group.x + group.width).toBeLessThanOrEqual(remove.x);
    expect(group.x).toBeGreaterThanOrEqual(0);
    const fits = () => document.documentElement.scrollWidth <= document.documentElement.clientWidth;
    expect(await page.evaluate(fits)).toBe(true);
    await shot('18b-days-move-buttons');
    await page.getByRole('textbox', { name: 'Note' }).focus();
    await expect(moves).toHaveCSS('clip-path', 'inset(50%)');
  });

  // Dragging is checked in Chromium; the unit tests cover the Move buttons that order the same way.
  if (testInfo.project.name.startsWith('chromium')) {
    await test.step('drag Ödəniş — Şəki above Gym and find that order after a reload', async () => {
      const boxes = page.getByRole('checkbox');
      await expect(boxes).toHaveText(['Gym', 'Ödəniş — Şəki']);
      const row = (name: string) =>
        page.getByRole('listitem').filter({ has: page.getByRole('checkbox', { name }) });
      const handle = row('Ödəniş — Şəki').locator(':scope > span[aria-hidden="true"]');
      const from = (await handle.boundingBox())!;
      const to = (await row('Gym').boundingBox())!;

      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(from.x + from.width / 2, to.y + 4, { steps: 12 });
      const saved = page.waitForResponse(
        (response) => response.url().endsWith('/reorder') && response.status() === 204,
      );
      await page.mouse.up();
      await saved;

      await expect(boxes).toHaveText(['Ödəniş — Şəki', 'Gym']);
      await page.reload();
      await expect(boxes).toHaveText(['Ödəniş — Şəki', 'Gym']);
    });
  }

  await test.step('delete the to-do Gym with two taps', async () => {
    await page.getByRole('button', { name: 'Delete Gym' }).click();
    await page.getByRole('button', { name: 'Tap again to delete Gym' }).click();
    await expect(toast('To-do deleted')).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Gym' })).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: 'Ödəniş — Şəki' })).toBeVisible();
  });

  await test.step('look at spending', async () => {
    await goTo(page, 'Expenses');
    await page.getByRole('tab', { name: 'Analytics' }).click();
    await expect(page).toHaveURL(/\/expenses\?tab=analytics$/);
    await expect(page.getByRole('heading', { name: 'Spent so far' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Spending by category' })).toBeVisible();
    await shot('19-spending');
    await expectPhoneLayout(page);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await shot('20-spending-end');
    await expectFocusRings(page);
  });

  await test.step('the browser console stayed clean', () => {
    expect(consoleProblems).toEqual([]);
  });
});
