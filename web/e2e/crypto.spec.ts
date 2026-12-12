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

/*
 * What the wallets show, from the recorded fixtures in server/test/fixtures/crypto/ as the stub serves them
 * (server/scripts/crypto-stub.ts). Money is USD cents; a token's value and each transfer are rounded half up on their own.
 *
 * Prices now (llama-current.json): SOL 58.7802975181469, USDC 0.9998796672, ETH 1462.6233216.
 * Prices at a transfer (the stub gives every asked moment the first point of llama-batch-historical.json):
 * SOL 217.75 (Solana), USDC 1, ETH 3717.31.
 */

// Solana wallet. Holds 1.5 SOL (solana-balance.json), 1.234567 USDC and 9,007,199.254740993 JitoSOL, which has no
// price, so it starts hidden.
//   SOL  1.5      x 58.7802975181469 = $88.1704  -> 8817
//   USDC 1.234567 x 0.9998796672     = $1.2344   -> 123
const SOLANA_VALUE = 8817 + 123; // 8940
// Transfers (solana-txs-page1/2.json; the failed one is skipped):
//   in  2 USDC   x 1       = 200
//   out 0.001 SOL x 217.75 = 21.775  -> 22
//   in  0.002 SOL x 217.75 = 43.55   -> 44
//   out 3 USDC   x 1       = 300
//   in  0.003 SOL x 217.75 = 65.325  -> 65
const SOLANA_IN = 200 + 44 + 65; // 309
const SOLANA_NET_IN = SOLANA_IN - (22 + 300); // -13
const SOLANA_GAIN = SOLANA_VALUE - SOLANA_NET_IN; // 8953

// Ethereum wallet. Holds 0.1 ETH (0x16345785d8a0000, alchemy-balance.json) and 1 USDC (0xf4240; the DAI balance is 0 and
// the LINK one failed, so both are left out).
//   ETH  0.1 x 1462.6233216 = $146.2623 -> 14626
//   USDC 1   x 0.9998796672 = $0.9999   -> 100
const ETH_ONLY_VALUE = 14626;
const ETHEREUM_VALUE = ETH_ONLY_VALUE + 100; // 14726
// Transfers (alchemy-transfers-*.json; the USDC row on both pages of the from stream counts once):
//   in  1 ETH     x 3717.31 = 3717.31   -> 371731
//   in  25 USDC   x 1       = 2500
//   out 0.5 ETH   x 3717.31 = 1858.655  -> 185866
//   out 10 USDC   x 1       = 1000
//   out 0.25 ETH  x 3717.31 = 929.3275  -> 92933
const ETHEREUM_IN = 371731 + 2500; // 374231
const ETHEREUM_NET_IN = ETHEREUM_IN - (185866 + 1000 + 92933); // 94432
const ETHEREUM_GAIN = ETHEREUM_VALUE - ETHEREUM_NET_IN; // -79706
// With USDC hidden its transfers leave the ROI too: in 371731, out 185866 + 92933, so net in 92932.
const ETHEREUM_GAIN_WITHOUT_USDC = ETH_ONLY_VALUE - (371731 - (185866 + 92933)); // -78306

const SOLANA_ADDRESS = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const ETHEREUM_ADDRESS = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';
const SEED_PHRASE = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

const money = (cents: number) =>
  `${cents < 0 ? '-' : ''}$${(Math.abs(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
const gain = (cents: number) => `${cents > 0 ? '+' : ''}${money(cents)}`;
const percent = (fraction: number) => `${(Math.round(fraction * 1000) / 10).toLocaleString('en-US')}%`;

test.beforeAll(() => resetDatabase());

test('two wallets sync from the providers and move the net worth', async ({ page }, testInfo) => {
  const shot = screenshots(page, testInfo);
  const toast = (text: string) => page.getByRole('status').filter({ hasText: text });
  const walletRow = (label: string) => page.getByRole('listitem', { name: label });
  const netWorth = page.getByRole('region', { name: 'Net worth' });
  const consoleProblems: string[] = [];
  const requests: { method: string; url: string; body: string | null }[] = [];
  const listRequests = () =>
    requests.filter(({ method, url }) => method === 'GET' && new URL(url).pathname === '/api/crypto/wallets');

  await test.step('log in', async () => {
    await logIn(page);
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') {
        consoleProblems.push(`${message.type()}: ${message.text()}`);
      }
    });
    page.on('pageerror', (error) => consoleProblems.push(`uncaught: ${error.message}`));
    page.on('request', (request) =>
      requests.push({ method: request.method(), url: request.url(), body: request.postData() }),
    );
  });

  await test.step('a bank account, so quick add has somewhere to start', async () => {
    // Quick add takes income into a wallet only next to at least one bank or cash account.
    await goTo(page, 'Accounts');
    await page.getByRole('button', { name: 'New account' }).click();
    const sheet = page.getByRole('dialog', { name: 'New account' });
    await sheet.getByLabel('Name').fill('Kapital USD');
    await sheet.getByLabel('Currency').selectOption('USD');
    await sheet.getByLabel('Opening balance').fill('100.00');
    await sheet.getByRole('button', { name: 'Add account' }).click();
    await expect(toast('Account added')).toBeVisible();
    await expect(sheet).toBeHidden();
    // The toast would sit over the screenshots that follow.
    await expect(toast('Account added')).toBeHidden();
  });

  await test.step('an account with no wallets shows the empty crypto section', async () => {
    await expect(page.getByText('No wallets yet. Add a public address to follow its balance.')).toBeVisible();
    await shot('crypto-01-accounts-empty');
    await expectPhoneLayout(page);
  });

  await test.step('a seed phrase is refused on the spot and never sent', async () => {
    await page.getByRole('button', { name: 'Add wallet' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add wallet' });
    await whenStill(sheet);
    await shot('crypto-02-add-wallet-empty');
    await expectPhoneLayout(page);
    await expectFocusInClear(sheet.getByLabel('Address'));

    await sheet.getByLabel('Label').fill('Not saved');
    await sheet.getByLabel('Address').fill(SEED_PHRASE);
    await expect(sheet.getByLabel('Address')).toHaveValue('');
    await expect(sheet.getByText('That looks like a private key or seed phrase.')).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Save' })).toBeDisabled();
    await whenStill(sheet);
    await shot('crypto-03-add-wallet-secret');
    await expectPhoneLayout(page);
    // Nothing went out while it was typed: no wallet was created and no request carries a word of the phrase.
    expect(
      requests.filter((request) => request.method === 'POST' && request.url.includes('/api/crypto/wallets')),
    ).toEqual([]);
    expect(
      requests.filter((request) => (request.body ?? '').includes('abandon') || request.url.includes('abandon')),
    ).toEqual([]);
  });

  await test.step('add a Solana wallet and it syncs', async () => {
    const sheet = page.getByRole('dialog', { name: 'Add wallet' });
    await sheet.getByLabel('Label').fill('Main Solana');
    await sheet.getByLabel('Address').fill(SOLANA_ADDRESS);
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(toast('Wallet added')).toBeVisible();
    await expect(sheet).toBeHidden();
    await expect(walletRow('Main Solana')).toContainText('Synced', { timeout: 60_000 });
    await expect(walletRow('Main Solana')).toContainText(money(SOLANA_VALUE));
    await expect(walletRow('Main Solana')).toContainText(`${gain(SOLANA_GAIN)} · ${percent(SOLANA_GAIN / SOLANA_IN)}`);
  });

  await test.step('add an Ethereum wallet and it syncs', async () => {
    await page.getByRole('button', { name: 'Add wallet' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add wallet' });
    await sheet.getByLabel('Label').fill('Main Ethereum');
    await sheet.getByText('Ethereum', { exact: true }).click();
    await sheet.getByLabel('Address').fill(ETHEREUM_ADDRESS);
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(toast('Wallet added')).toBeVisible();
    await expect(sheet).toBeHidden();
    await expect(walletRow('Main Ethereum')).toContainText('Synced', { timeout: 60_000 });
    await expect(walletRow('Main Ethereum')).toContainText(money(ETHEREUM_VALUE));
    await expect(walletRow('Main Ethereum')).toContainText(
      `${gain(ETHEREUM_GAIN)} · ${percent(ETHEREUM_GAIN / ETHEREUM_IN)}`,
    );
    await expect(page.getByRole('button', { name: 'Add wallet' })).toBeVisible();
    await page.getByRole('heading', { name: 'Crypto' }).scrollIntoViewIfNeeded();
    await shot('crypto-04-accounts-wallets');
    await expectPhoneLayout(page);
    await expectFocusRings(page, 60);
    await expectLastRowInClear(page, walletRow('Main Solana'));
    await shot('crypto-04b-accounts-end');
  });

  await test.step('Home counts both wallets in its net worth tile', async () => {
    await goTo(page, 'Home');
    await expect(netWorth).toContainText(`Banks ${money(10000)}`);
    await expect(netWorth).toContainText(`Crypto ${money(SOLANA_VALUE + ETHEREUM_VALUE)}`);
    await shot('crypto-05-home-net-worth');
    await expectPhoneLayout(page);
  });

  await test.step('the Solana wallet page lists its tokens, and an unpriced one starts hidden', async () => {
    await goTo(page, 'Accounts');
    await walletRow('Main Solana').getByRole('link').click();
    await expect(page.getByRole('heading', { name: 'Main Solana' })).toBeVisible();
    await expect(page.getByText(money(SOLANA_VALUE)).first()).toBeVisible();
    const stats = page.locator('dl');
    await expect(stats).toContainText(`Money in${money(SOLANA_IN)}`);
    await expect(stats).toContainText(`Net in${money(SOLANA_NET_IN)}`);
    await expect(stats).toContainText(`Gain${gain(SOLANA_GAIN)}`);
    await expect(stats).toContainText(`Return${percent(SOLANA_GAIN / SOLANA_IN)}`);

    await expect(page.getByRole('listitem', { name: 'SOL', exact: true })).toContainText('1.5');
    await expect(page.getByRole('listitem', { name: 'USDC' })).toContainText('1.2345');
    // JitoSOL has no price, so DefiLlama gives it no name either and it shows by its shortened mint.
    await expect(page.getByRole('listitem', { name: 'J1to…GCPn' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Hidden tokens (1)' }).click();
    // Cut off at two decimals for a number this big, never rounded up.
    await expect(page.getByRole('listitem', { name: 'J1to…GCPn' })).toContainText('9,007,199.25');
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot('crypto-06-wallet-page');
    await expectPhoneLayout(page);
    await expectFocusRings(page);
    await expectLastRowInClear(page, page.getByRole('button', { name: 'Archive wallet' }));
    await shot('crypto-06b-wallet-tokens');
  });

  await test.step('Refresh syncs again and counts nothing twice', async () => {
    const solanaChain = () =>
      page.evaluate(async () => {
        const { wallets } = (await (await fetch('/api/crypto/wallets')).json()) as {
          wallets: { label: string; chains: { status: string; lastSyncedAt: string }[] }[];
        };
        const [chain] = wallets.find((wallet) => wallet.label === 'Main Solana')!.chains;
        return chain!;
      });
    const before = await solanaChain();
    await page.getByRole('button', { name: 'Refresh' }).click();
    await expect
      .poll(
        async () => {
          const now = await solanaChain();
          return now.status === 'ok' && now.lastSyncedAt !== before.lastSyncedAt;
        },
        { timeout: 60_000 },
      )
      .toBe(true);
    await page.reload();
    await expect(page.locator('dl')).toContainText(`Money in${money(SOLANA_IN)}`);
    await expect(page.locator('dl')).toContainText(`Gain${gain(SOLANA_GAIN)}`);
  });

  await test.step('hiding the Ethereum USDC drops the value and opens a hidden group', async () => {
    await goTo(page, 'Accounts');
    await walletRow('Main Ethereum').getByRole('link').click();
    await expect(page.getByRole('heading', { name: 'Main Ethereum' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Hidden tokens/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Hide USDC' }).click();
    await expect(page.getByRole('button', { name: 'Hidden tokens (1)' })).toBeVisible();
    await expect(page.getByRole('listitem', { name: 'USDC' })).toHaveCount(0);
    await expect(page.getByText(money(ETH_ONLY_VALUE)).first()).toBeVisible();
    await expect(page.getByText(money(ETHEREUM_VALUE))).toHaveCount(0);
    await expect(page.locator('dl')).toContainText(`Gain${gain(ETHEREUM_GAIN_WITHOUT_USDC)}`);
    await page.getByRole('button', { name: 'Hidden tokens (1)' }).click();
    await expect(page.getByRole('button', { name: 'Show USDC' })).toBeVisible();
    await expectLastRowInClear(page, page.getByRole('button', { name: 'Archive wallet' }));
    await shot('crypto-07-wallet-hidden-token');
    await expectPhoneLayout(page);

    await goTo(page, 'Home');
    await expect(netWorth).toContainText(`Crypto ${money(SOLANA_VALUE + ETH_ONLY_VALUE)}`);
  });

  await test.step('income into a wallet leaves its value alone and shows on Transactions', async () => {
    await page.getByRole('button', { name: 'Add expense' }).click();
    // The sheet is called Add income once Income is picked.
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('button', { name: 'Income' }).click();
    await expect(sheet.getByLabel('Amount')).toBeVisible();
    await sheet.getByLabel('Amount').fill('25');
    await sheet.getByText('Crypto income', { exact: true }).click();
    await sheet.getByLabel('Paid into').selectOption({ label: 'Main Solana · wallet' });
    await whenStill(sheet);
    await shot('crypto-08-quick-add-income-wallet');
    await expectPhoneLayout(page);
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(toast('Income added')).toBeVisible();
    await expect(sheet).toBeHidden();

    await goTo(page, 'Transactions');
    const row = page.getByRole('button', { name: /^Crypto income Main Solana · wallet/ });
    await expect(row).toBeVisible();
    await expect(row).toContainText('25.00');
    await expect(toast('Income added')).toBeHidden();
    await shot('crypto-09-transactions-wallet-income');
    await expectPhoneLayout(page);
    await expectLastRowInClear(page, row);

    await goTo(page, 'Accounts');
    await expect(walletRow('Main Solana')).toContainText(money(SOLANA_VALUE));
    await expect(page.getByRole('listitem', { name: 'Main Solana · wallet' })).toHaveCount(0);
  });

  await test.step('archiving a wallet takes it out of the net worth', async () => {
    await walletRow('Main Ethereum').getByRole('link').click();
    await expect(page.getByRole('heading', { name: 'Main Ethereum' })).toBeVisible();
    await page.getByRole('button', { name: 'Archive wallet' }).click();
    await page.getByRole('button', { name: 'Tap again to archive' }).click();
    await expect(toast('Wallet archived')).toBeVisible();
    const listRequestsAtArchive = listRequests().length;
    await expect(page).toHaveURL(/\/accounts$/);
    await page.getByRole('button', { name: 'Archived (1)' }).click();
    await expect(walletRow('Main Ethereum')).toBeVisible();
    await expect(toast('Wallet archived')).toBeHidden();
    // Accounts loads the list once; an archived wallet has nothing waiting, so nothing asks again.
    await page.waitForTimeout(5000);
    expect(listRequests().length - listRequestsAtArchive).toBeLessThanOrEqual(1);
    await walletRow('Main Ethereum').scrollIntoViewIfNeeded();
    await shot('crypto-10-accounts-archived-wallet');
    await expectPhoneLayout(page);

    await goTo(page, 'Home');
    await expect(netWorth).toContainText(`Crypto ${money(SOLANA_VALUE)}`);
    // The 25.00 of income went into the wallet's account, not a bank.
    await expect(netWorth).toContainText(`Banks ${money(10000)}`);
  });

  await test.step('Unarchive syncs an archived wallet again', async () => {
    await goTo(page, 'Accounts');
    await page.getByRole('button', { name: 'Archived (1)' }).click();
    await walletRow('Main Ethereum').getByRole('link').click();
    await page.getByRole('button', { name: 'Unarchive wallet' }).click();
    await expect(toast('Wallet unarchived')).toBeVisible();
    const chain = page.getByRole('listitem', { name: 'Ethereum' });
    await expect(chain).toContainText('Synced just now', { timeout: 60_000 });
    await expect(chain.getByRole('button', { name: 'Refresh' })).toBeEnabled();
  });

  expect(consoleProblems).toEqual([]);
});

test('long labels and token names are cut off, not pushed off the screen', async ({ page }, testInfo) => {
  const shot = screenshots(page, testInfo);
  const label = 'A wallet label that runs on and on and on and on and on, to 60 ch';
  const symbol = 'SCAMTOKENWITHAVERYLONGSYMBOLTHATGOESONANDON';
  const chain = {
    chain: 'solana',
    status: 'ok',
    error: null,
    lastSyncedAt: new Date().toISOString(),
    historyDone: true,
    transfers: 3,
  };
  const wallet = {
    id: '3f0c2f0e-8c7a-4a53-9c43-0d6c1b7d2a10',
    label,
    family: 'solana',
    address: SOLANA_ADDRESS,
    archived: false,
    chains: [chain],
    valueMinor: 123456789012345,
    roi: { inMinor: 100000000000000, netInMinor: 90000000000000, roiMinor: 33456789012345, roiPct: 123456.789 },
    hiddenCount: 0,
  };
  const token = (name: string, amount: string, valueMinor: number | null) => ({
    chain: 'solana',
    token: name,
    symbol: name,
    name,
    amount,
    priceUsd: null,
    valueMinor,
    mode: 'auto',
    visible: true,
  });
  const tokens = [token(symbol, '123456789012345678901234567890.123456', 123456789012345), token('SOL', '1.5', 8817)];

  await logIn(page);
  // The wallets come from the page's own answers here, because the providers never send a name this long.
  await page.route('**/api/crypto/wallets?*', (route) =>
    route.fulfill({ json: { wallets: [wallet], totalMinor: wallet.valueMinor } }),
  );
  await page.route(`**/api/crypto/wallets/${wallet.id}?*`, (route) => route.fulfill({ json: { wallet, tokens } }));

  await goTo(page, 'Accounts');
  const row = page.getByRole('listitem', { name: label });
  await expect(row).toBeVisible();
  await page.getByRole('heading', { name: 'Crypto' }).scrollIntoViewIfNeeded();
  await shot('crypto-11-long-label-accounts');
  await expectPhoneLayout(page);

  await row.getByRole('link').click();
  await expect(page.getByRole('heading', { name: label })).toBeVisible();
  await expect(page.getByRole('listitem', { name: symbol })).toBeVisible();
  await shot('crypto-12-long-label-wallet');
  await expectPhoneLayout(page);
  await page.getByRole('listitem', { name: symbol }).scrollIntoViewIfNeeded();
  await shot('crypto-13-long-token-wallet');
});
