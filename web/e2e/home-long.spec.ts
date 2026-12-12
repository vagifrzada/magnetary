import { expect, test, type Locator } from '@playwright/test';
import { expectLastRowInClear, expectPhoneLayout, goTo, logIn, resetDatabase, screenshots, whenStill } from './support';

test.beforeAll(() => resetDatabase());

const WALLET_LABEL = 'A wallet label that runs on and on and on and on to 60 chars';
// It starts with "A" so that, with the default bills (due on the 1st, Claude and Spotify), it is the one Home names.
const BILL_NAME = 'A bill name that runs on and on and on and on up to 60 chars';

/** Cut off with an ellipsis: the box is narrower than its text and says so. */
async function expectTruncated(element: Locator): Promise<void> {
  await expect(element).toHaveCSS('text-overflow', 'ellipsis');
  expect(await element.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
}

/** The figure sits wholly inside its tile, on one line, with no digits spilling out of its own box. */
async function expectInside(figure: Locator, tile: Locator): Promise<void> {
  const inner = (await figure.boundingBox())!;
  const outer = (await tile.boundingBox())!;
  expect(inner.x).toBeGreaterThanOrEqual(outer.x);
  expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width);
  expect(inner.height).toBeLessThan(30);
  expect(await figure.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
}

test('Home keeps a huge balance and 60-character names on the phone screen', async ({ page }, testInfo) => {
  const shot = screenshots(page, testInfo);
  const toast = (text: string) => page.getByRole('status').filter({ hasText: text });
  expect(WALLET_LABEL).toHaveLength(60);
  expect(BILL_NAME).toHaveLength(60);

  await logIn(page);

  await test.step('an AZN account opened with 1234567.89', async () => {
    await goTo(page, 'Accounts');
    await page.getByRole('button', { name: 'New account' }).click();
    const sheet = page.getByRole('dialog', { name: 'New account' });
    await sheet.getByLabel('Name').fill('Kapital AZN');
    await sheet.getByLabel('Currency').selectOption('AZN');
    await sheet.getByLabel('Opening balance').fill('1234567.89');
    await sheet.getByRole('button', { name: 'Add account' }).click();
    await expect(toast('Account added')).toBeVisible();
    await expect(sheet).toBeHidden();
  });

  await test.step('a bill with a 60-character name', async () => {
    await goTo(page, 'Expenses');
    await page.getByRole('link', { name: 'All bills' }).click();
    await page.getByRole('button', { name: 'Add bill' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add bill' });
    await sheet.getByLabel('Name').fill(BILL_NAME);
    await sheet.getByLabel('Amount').fill('20');
    await sheet.getByLabel('Category').selectOption({ label: 'Subscriptions' });
    await sheet.getByLabel('Due day').fill('1');
    await whenStill(sheet);
    await sheet.getByRole('button', { name: 'Add bill' }).click();
    await expect(toast('Bill added')).toBeVisible();
    await expect(sheet).toBeHidden();
  });

  await test.step('a wallet with a 60-character label, on the answers Home gets', async () => {
    // The providers never send a label this long, so Home's own answer is changed on its way to the page.
    await page.route('**/api/home?*', async (route) => {
      const response = await route.fetch();
      const home = (await response.json()) as { tiles: Record<string, { ok: boolean; data: object }> };
      home.tiles['crypto-wallets']!.data = {
        totalMinor: 123456789,
        wallets: [{ id: '3f0c2f0e-8c7a-4a53-9c43-0d6c1b7d2a10', label: WALLET_LABEL, roiPct: 1234.567 }],
      };
      await route.fulfill({ response, json: home });
    });
  });

  await test.step('Home in AZN fits the screen, with the total a size smaller and the names cut off', async () => {
    await goTo(page, 'Home');
    await page.getByRole('group', { name: 'Display currency' }).getByRole('button', { name: 'AZN' }).click();

    const netWorth = page.getByRole('region', { name: 'Net worth' });
    const total = netWorth.locator('[aria-live]').first();
    await expect(total).toHaveAttribute('aria-label', '1,234,567.89 ₼');
    await expect(total).toHaveCSS('font-size', '34px');
    const crypto = page.getByRole('region', { name: 'Crypto' });
    await expect(crypto.locator('[aria-live]').first()).toHaveAttribute('aria-label', '1,234,567.89 ₼');
    await expectInside(crypto.locator('[aria-live]').first(), crypto);
    await expectTruncated(crypto.getByText(WALLET_LABEL));
    await expectTruncated(page.getByRole('region', { name: /^Monthly bills/ }).getByText(BILL_NAME));
    await shot('home-long');
    await expectPhoneLayout(page);
    await expectLastRowInClear(page, page.getByRole('region', { name: 'Crypto' }));
    await shot('home-long-end');
  });
});
