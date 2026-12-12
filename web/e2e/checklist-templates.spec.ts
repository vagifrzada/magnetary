import { expect, test } from '@playwright/test';
import { expectPhoneLayout, goTo, logIn, resetDatabase, screenshots, whenStill } from './support';

test.beforeAll(() => resetDatabase());

/** Today in Baku, which is the day the app and the server both call today. */
function bakuToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baku' }).format(new Date());
}

function shift(date: string, days: number): string {
  const moved = new Date(`${date}T00:00:00Z`);
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, 10);
}

const PREVIEW_LINE = 'Preview: templates add these when the day starts.';
// Four columns wide enough to need the table's own sideways scroll, and an address far longer than the screen.
const TABLE = '| Item | Shop | Price | Paid |\n| - | - | - | - |\n| Milk | Neptun | 2.10 | yes |';
const ADDRESS = `https://example.com/${'a'.repeat(280)}`;
const NOTE = `**Buy** milk\nCall Elvin\n\n${TABLE}\n\n${ADDRESS}`;

test('checklist templates, previews, Fill from template and markdown notes on a phone', async ({ page }, testInfo) => {
  const shot = screenshots(page, testInfo);
  const toast = (text: string) => page.getByRole('status').filter({ hasText: text });
  const today = bakuToday();
  const tomorrow = shift(today, 1);
  const dayAfterTomorrow = shift(today, 2);
  const todos = page.getByRole('region', { name: 'To-dos' });
  const stretch = page.getByRole('checkbox', { name: 'Stretch', exact: true });
  const water = page.getByRole('checkbox', { name: 'Water the plants', exact: true });

  await test.step('see that there are no templates yet', async () => {
    await logIn(page);
    await goTo(page, 'Checklist');
    await expect(page.getByRole('heading', { level: 1, name: 'Checklist' })).toBeAttached();
    await page.getByRole('link', { name: 'Templates', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Templates' })).toBeAttached();
    await expect(page.getByText('No templates yet. Add one for the things you do on a schedule.')).toBeVisible();
    await expectPhoneLayout(page);
  });

  await test.step('add the template Morning routine that repeats every day', async () => {
    await page.getByRole('button', { name: 'Add template' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add template' });
    await sheet.getByLabel('Name').fill('Morning routine');
    await expect(sheet.getByLabel('Repeats')).toHaveValue('daily');
    await sheet.getByLabel('Items').fill('Stretch\nWater the plants');
    await whenStill(sheet);
    await expectPhoneLayout(page);
    await sheet.getByRole('button', { name: 'Add template' }).click();
    await expect(toast('Template added')).toBeVisible();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('listitem', { name: 'Morning routine' })).toContainText('Every day · 2 items');
    await shot('templates');
    await expectPhoneLayout(page);
  });

  await test.step('see today filled from it, and delete Stretch with two taps for good', async () => {
    await goTo(page, 'Checklist');
    await expect(stretch).toBeVisible();
    await expect(water).toBeVisible();
    await expectPhoneLayout(page);

    await page.getByRole('button', { name: 'Delete Stretch', exact: true }).click();
    await page.getByRole('button', { name: 'Tap again to delete Stretch', exact: true }).click();
    await expect(toast('To-do deleted')).toBeVisible();
    await expect(stretch).toHaveCount(0);

    await page.reload();
    await expect(water).toBeVisible();
    await expect(stretch).toHaveCount(0);
  });

  await test.step('bring Stretch back with Fill from template', async () => {
    await page.getByRole('button', { name: 'Fill from template' }).click();
    const sheet = page.getByRole('dialog', { name: 'Fill from template' });
    await whenStill(sheet);
    await expectPhoneLayout(page);
    await sheet.getByRole('button', { name: /Morning routine/ }).click();
    await expect(toast('Filled from Morning routine.')).toBeVisible();
    await expect(sheet).toBeHidden();
    await expect(stretch).toBeVisible();
    await expect(stretch).toHaveAttribute('aria-checked', 'false');
    await expectPhoneLayout(page);
  });

  await test.step('see tomorrow as a preview, and store it by ticking Water the plants', async () => {
    await page.getByRole('button', { name: 'Next day' }).click();
    await expect(page).toHaveURL(new RegExp(`/checklist\\?date=${tomorrow}$`));
    await expect(page.getByText(PREVIEW_LINE)).toBeVisible();
    await expect(stretch).toHaveAccessibleDescription('Preview');
    await expect(water).toHaveAccessibleDescription('Preview');
    await expectPhoneLayout(page);

    await water.click();
    await expect(water).toHaveAttribute('aria-checked', 'true');
    // The tick is optimistic; the line goes once the save has stored the day and the list has loaded again.
    await expect(page.getByText(PREVIEW_LINE)).toHaveCount(0);

    await page.reload();
    await expect(water).toHaveAttribute('aria-checked', 'true');
    await expect(stretch).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByText(PREVIEW_LINE)).toHaveCount(0);
    await expect(todos.getByText('Preview', { exact: true })).toHaveCount(0);
    await expectPhoneLayout(page);
  });

  await test.step('add Read 20 pages to the template, switch it off and see what it changes', async () => {
    await page.goto('/checklist/templates');
    await page.getByRole('link', { name: /Morning routine/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Morning routine' })).toBeAttached();
    const items = page.getByRole('region', { name: 'Items' });
    await page.getByLabel('Add an item').fill('Read 20 pages');
    await page.getByLabel('Add an item').press('Enter');
    await expect(items.getByText('Read 20 pages', { exact: true })).toBeVisible();
    await expect(items.getByText('Starts tomorrow', { exact: true })).toBeVisible();

    // The switch itself is visually hidden; its label is what a thumb hits.
    await page.getByText('Fills Checklist', { exact: true }).click();
    await expect(toast('Template switched off.')).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Fills Checklist' })).not.toBeChecked();
    await shot('template');
    await expectPhoneLayout(page);

    // Today was stored before the item was added and stays as it was.
    await page.goto('/checklist');
    await expect(stretch).toBeVisible();
    await expect(water).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Read 20 pages' })).toHaveCount(0);

    // A day that nothing stored yet has no template to preview any more.
    await page.goto(`/checklist?date=${dayAfterTomorrow}`);
    await expect(page.getByText('Nothing planned yet. Add a to-do or fill from a template.')).toBeVisible();
    await expect(page.getByText(PREVIEW_LINE)).toHaveCount(0);
    await expectPhoneLayout(page);
  });

  await test.step('archive the template and restore it', async () => {
    await page.goto('/checklist/templates');
    await page.getByRole('link', { name: /Morning routine/ }).click();
    await page.getByRole('button', { name: 'Archive template' }).click();
    await expect(toast('Template archived')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Templates' })).toBeAttached();
    await expect(page.getByText('No templates yet. Add one for the things you do on a schedule.')).toBeVisible();
    const archived = page.getByRole('button', { name: 'Archived (1)' });
    await expect(archived).toBeVisible();
    await archived.click();
    await expectPhoneLayout(page);

    await page.getByRole('button', { name: 'Restore Morning routine' }).click();
    await expect(toast('Template restored')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Archived/ })).toHaveCount(0);
    await expect(page.getByRole('listitem', { name: 'Morning routine' })).toBeVisible();
    await expectPhoneLayout(page);
  });

  await test.step('write a markdown note and read it on Preview and on Home', async () => {
    await goTo(page, 'Checklist');
    await expect(water).toBeVisible();
    const note = page.getByRole('textbox', { name: 'Note' });
    const saved = page.waitForResponse(
      (response) => response.url().includes('/note') && response.request().method() === 'PUT',
    );
    await note.fill(NOTE);
    await saved;

    await page.getByRole('tab', { name: 'Preview' }).click();
    const preview = page.locator('[data-markdown]');
    await expect(preview.locator('strong', { hasText: 'Buy' })).toBeVisible();
    // toHaveText folds whitespace, so the line break is asserted as the element itself.
    await expect(preview.locator('p').first().locator('br')).toHaveCount(1);
    await expect(preview.getByRole('table')).toBeVisible();
    const link = preview.getByRole('link');
    await expect(link).toHaveAttribute('href', ADDRESS);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await expectPhoneLayout(page);
    await shot('checklist-note', { fullPage: true });

    await goTo(page, 'Home');
    const tile = page.getByRole('region', { name: 'Today’s note' });
    await expect(tile).toContainText(/Buy milk\s+Call Elvin/);
    expect(await tile.evaluate((element) => (element as HTMLElement).innerText)).toMatch(/Buy milk\s*\n\s*Call Elvin/);
    await expect(tile).not.toContainText('**');
    await expectPhoneLayout(page);
  });
});
