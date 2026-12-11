import { expect, test } from '@playwright/test';
import { logIn, resetDatabase } from './support';

test.beforeAll(() => resetDatabase());

// A phone's date field is a picker; typing a year is what a keyboard on a desktop does.
test.use({ isMobile: false, hasTouch: false, viewport: { width: 1280, height: 800 } });

test('typing a year into the Checklist date field lands on that day', async ({
  page,
  browserName,
}) => {
  await logIn(page);
  await expect(page).not.toHaveURL(/\/login$/);
  await page.goto('/checklist');
  const field = page.getByLabel('Go to date');
  const today = await field.inputValue();
  const box = (await field.boundingBox())!;
  const at = (share: number) => page.mouse.click(box.x + box.width * share, box.y + box.height / 2);

  // The year is typed digit by digit, so the field passes through 0002, 0020 and 0202 on its way
  // to 2024. WebKit takes the year alone; Chromium moves on by itself after each segment, so it
  // gets a whole date in which the day and the month read the same in any locale.
  let typed = `2024${today.slice(4)}`;
  if (browserName === 'webkit') {
    await at(0.7);
    await page.keyboard.type('2024');
  } else {
    typed = '2024-04-04';
    await at(0.1);
    await page.keyboard.type('04042024');
  }

  await expect(page).toHaveURL(new RegExp(`/checklist\\?date=${typed}$`));
  await expect(field).toHaveValue(typed);
  await expect(page.getByText('Nothing was planned for this day.')).toBeVisible();
});
