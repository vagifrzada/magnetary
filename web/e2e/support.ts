import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';
import { E2E_DATABASE_URL, E2E_PASSWORD } from './env';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

/** Empties the e2e database and seeds it again with the defaults and the fixture rates: a fresh install. */
export function resetDatabase(): void {
  execFileSync('npm', ['run', 'e2e:reset', '-w', 'server'], {
    cwd: repoRoot,
    env: { ...process.env, TEST_DATABASE_URL: E2E_DATABASE_URL },
    stdio: 'pipe',
  });
}

/** The line closing the Limits section, for the current month in Baku: "Left to spend until Dec 31". */
export function leftToSpendLabel(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Baku',
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(now);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  // Day 0 of the next month is the last day of this one.
  const lastDay = new Date(Date.UTC(part('year'), part('month'), 0));
  const text = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
  }).format(lastDay);
  return `Left to spend until ${text}`;
}

export async function logIn(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('Password').fill(E2E_PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('heading', { name: 'Board' })).toBeAttached();
}

/** Goes to a page through the bottom nav, the way a thumb would (Accounts, Transactions and Settings sit under More). */
export async function goTo(page: Page, name: string): Promise<void> {
  const nav = page.getByRole('navigation', { name: 'Main' });
  if (name === 'Accounts' || name === 'Transactions' || name === 'Settings') {
    await nav.getByRole('button', { name: 'More' }).click();
  }
  await nav.getByRole('link', { name }).click();
  await expect(nav.getByRole('link', { name: 'Settings' })).toHaveCount(0);
}

/** Waits until a moving element (a sheet sliding up) has stopped. */
export async function whenStill(locator: Locator): Promise<void> {
  let last = '';
  await expect
    .poll(async () => {
      const box = JSON.stringify(await locator.boundingBox());
      const still = box === last;
      last = box;
      return still;
    })
    .toBe(true);
}

/**
 * Waits until nothing on the page moves: no transition or animation still running, and every rolling
 * number showing its final amount (the label holds it while the digits roll).
 */
export async function settled(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.getAnimations().every((animation) => animation.playState !== 'running') &&
          [...document.querySelectorAll('[aria-live="polite"][aria-label]')].every(
            (number) => number.lastElementChild?.textContent === number.ariaLabel,
          ),
      ),
    )
    .toBe(true);
}

/** Saves a screenshot of the settled page as `e2e/screenshots/<project>/<step>.png`. */
export function screenshots(page: Page, testInfo: TestInfo) {
  return async (step: string, options: { fullPage?: boolean } = {}) => {
    await settled(page);
    const path = fileURLToPath(
      new URL(`./screenshots/${testInfo.project.name}/${step}.png`, import.meta.url),
    );
    await page.screenshot({ path, ...options });
  };
}

/**
 * What is wrong with the screen on a phone: anything wider than the screen, controls running off it,
 * and tap targets smaller than 44 by 44 px. A visually hidden radio counts by its label, which is what
 * the thumb hits. Controls that are not shown (opacity 0, or visually hidden like the Move buttons
 * that appear only on keyboard focus) are not tap targets.
 */
export async function expectPhoneLayout(page: Page): Promise<void> {
  const problems = await page.evaluate(() => {
    const found: string[] = [];
    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > width) {
      found.push(`the page scrolls sideways (${document.documentElement.scrollWidth}px wide)`);
    }
    // `sr-only` clips its element to nothing with `clip-path: inset(50%)`.
    const shown = (element: Element | null): boolean => {
      if (element === null) return true;
      const style = getComputedStyle(element);
      return style.opacity !== '0' && style.clipPath !== 'inset(50%)' && shown(element.parentElement);
    };
    const describe = (element: Element) =>
      `${element.tagName.toLowerCase()} "${(element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 40)}"`;
    const controls = document.querySelectorAll(
      'a[href], button, input:not([type="hidden"]), select, textarea, [role="checkbox"]',
    );
    for (const control of controls) {
      const target = control.matches('.sr-only') ? control.closest('label') : control;
      if (target === null || !shown(target)) continue;
      const box = target.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      if (box.right > width + 0.5 || box.left < -0.5)
        found.push(`${describe(target)} runs off the screen`);
      if (box.width < 44 || box.height < 44) {
        found.push(`${describe(target)} is ${Math.round(box.width)}x${Math.round(box.height)}`);
      }
    }
    return found;
  });
  expect(problems).toEqual([]);
}

/** Focuses a field the way a tap or Tab would and checks that the top bar, the Add expense button and the nav leave it clear. */
export async function expectFocusInClear(field: Locator): Promise<void> {
  await field.focus();
  const covered = await field.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const floating = [
      document.querySelector('header'),
      document.querySelector('nav[aria-label="Main"]'),
      [...document.querySelectorAll('button')].find((button) =>
        button.textContent?.includes('Add expense'),
      ),
    ];
    return floating.some((other) => {
      const over = other?.getBoundingClientRect();
      return (
        over !== undefined &&
        over.left < box.right &&
        box.left < over.right &&
        over.top < box.bottom &&
        box.top < over.bottom
      );
    });
  });
  expect(
    covered,
    'the focused field sits under the top bar, the Add expense button or the nav',
  ).toBe(false);
}

/** Scrolls to the very end of the page and checks that its last row stays above the Add expense button. */
export async function expectLastRowInClear(page: Page, lastRow: Locator): Promise<void> {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await settled(page);
  const row = await lastRow.boundingBox();
  const button = await page.getByRole('button', { name: 'Add expense' }).boundingBox();
  expect(row!.y + row!.height).toBeLessThanOrEqual(button!.y);
}

/**
 * Tabs through the page from the top and lists every control that takes focus without showing a
 * focus ring: on itself, on the wrapper that draws it (the add to-do line), or on the pill drawn for
 * a visually hidden radio.
 */
export async function expectFocusRings(page: Page, maxTabs = 40): Promise<void> {
  // Start at the top of the page. Safari moves Tab only between fields; Option+Tab reaches everything.
  await page.evaluate(() => {
    document.body.tabIndex = -1;
    document.body.focus();
    document.body.removeAttribute('tabindex');
  });
  const tab = page.context().browser()?.browserType().name() === 'webkit' ? 'Alt+Tab' : 'Tab';
  const missing: string[] = [];
  const seen = new Set<string>();
  let last = '';
  for (let i = 0; i < maxTabs; i += 1) {
    await page.keyboard.press(tab);
    const result = await page.evaluate(() => {
      const element = document.activeElement;
      if (element === null || element === document.body) return null;
      const ring = (candidate: Element | null | undefined) => {
        if (!candidate) return false;
        const style = getComputedStyle(candidate);
        return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
      };
      const label = `${element.tagName.toLowerCase()} "${(element.getAttribute('aria-label') ?? element.textContent ?? element.getAttribute('placeholder') ?? '').trim().slice(0, 40)}"`;
      const box = element.getBoundingClientRect();
      return {
        key: `${label}@${Math.round(box.top + window.scrollY)}`,
        label,
        visible:
          ring(element) ||
          ring(element.parentElement?.closest('form')) ||
          ring(element.nextElementSibling),
      };
    });
    if (result === null) break;
    // Tab steps through the day, month and year of a date field without leaving it.
    if (result.key === last) continue;
    if (seen.has(result.key)) break;
    last = result.key;
    seen.add(result.key);
    if (!result.visible) missing.push(result.label);
  }
  // A walk that never got going (Tab not moving focus) would prove nothing.
  expect(seen.size).toBeGreaterThan(5);
  expect(missing).toEqual([]);
}
