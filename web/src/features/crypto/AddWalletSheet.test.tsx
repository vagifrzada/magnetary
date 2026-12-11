import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse, mockApi } from '../../test-utils';
import { deferred, requestsTo } from '../board/boardFixtures';
import {
  ETH_ADDRESS,
  ETH_WALLET,
  noAccountsRoutes,
  NOW,
  renderCrypto,
  SOL_ADDRESS,
  SOL_WALLET,
  URLS,
  walletsServer,
} from './cryptoFixtures';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const SECRET_ERROR = 'That looks like a private key or seed phrase. Never share it. Paste the public address instead.';
const PHRASE = 'witch collapse practice feed shame open despair creek road again ice least';
const HEX_KEY = `0x${'ab12'.repeat(16)}`;

type User = ReturnType<typeof userEvent.setup>;

async function openSheet(user: User) {
  await user.click(await screen.findByRole('button', { name: 'Add wallet' }));
  return screen.findByRole('dialog', { name: 'Add wallet' });
}

const save = (dialog: HTMLElement) => within(dialog).getByRole('button', { name: 'Save' });

/** Requests that carry a body: none of them may be sent while a secret is refused. */
function sentBodies(fetchMock: ReturnType<typeof mockApi>) {
  return fetchMock.mock.calls.filter(([, init]) => init?.body !== undefined);
}

function setup(extra: Record<string, ReturnType<typeof jsonResponse> | (() => Response | Promise<Response>)> = {}) {
  const server = walletsServer([]);
  const fetchMock = mockApi({ ...noAccountsRoutes(), ...server.routes, ...extra });
  return { server, fetchMock, ...renderCrypto() };
}

describe('AddWalletSheet', () => {
  it('opens with its fields and the public-address-only note', async () => {
    const user = userEvent.setup();
    setup();
    const dialog = await openSheet(user);

    expect(within(dialog).getByLabelText('Label')).toHaveValue('');
    expect(within(dialog).getByRole('radiogroup', { name: 'Network' })).toBeInTheDocument();
    expect(within(dialog).getByRole('radio', { name: 'Solana' })).toBeChecked();
    expect(within(dialog).getByRole('radio', { name: 'Ethereum' })).not.toBeChecked();
    const address = within(dialog).getByLabelText('Address');
    expect(address).toHaveValue('');
    expect(address).toHaveAccessibleDescription(
      'Public address only. The app never asks for a private key or seed phrase.',
    );
    expect(save(dialog)).toBeEnabled();
  });

  it('adds a Solana wallet, says so and closes', async () => {
    const user = userEvent.setup();
    const { server, fetchMock } = setup({ [URLS.create]: jsonResponse(201, SOL_WALLET) });
    const dialog = await openSheet(user);

    await user.type(within(dialog).getByLabelText('Label'), '  Main Solana ');
    await user.type(within(dialog).getByLabelText('Address'), ` ${SOL_ADDRESS} `);
    server.add(SOL_WALLET);
    await user.click(save(dialog));

    expect(await screen.findByText('Wallet added')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.create)).toEqual([
      { label: 'Main Solana', family: 'solana', address: SOL_ADDRESS },
    ]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByRole('listitem', { name: 'Main Solana' })).toBeInTheDocument();
  });

  it('adds an Ethereum wallet with the evm family', async () => {
    const user = userEvent.setup();
    const { fetchMock } = setup({ [URLS.create]: jsonResponse(201, ETH_WALLET) });
    const dialog = await openSheet(user);

    await user.type(within(dialog).getByLabelText('Label'), 'Cold storage');
    await user.click(within(dialog).getByRole('radio', { name: 'Ethereum' }));
    await user.type(within(dialog).getByLabelText('Address'), ETH_ADDRESS);
    await user.click(save(dialog));

    expect(await screen.findByText('Wallet added')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.create)).toEqual([
      { label: 'Cold storage', family: 'evm', address: ETH_ADDRESS },
    ]);
  });

  it('asks for what is missing without a request', async () => {
    const user = userEvent.setup();
    const { fetchMock } = setup();
    const dialog = await openSheet(user);

    await user.click(save(dialog));

    expect(within(dialog).getByText('Enter a name.')).toBeInTheDocument();
    expect(within(dialog).getByText('Paste the public address.')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Label')).toBeInvalid();
    expect(sentBodies(fetchMock)).toHaveLength(0);
  });

  it('checks the address against the chosen network before any request', async () => {
    const user = userEvent.setup();
    const { fetchMock } = setup();
    const dialog = await openSheet(user);
    await user.type(within(dialog).getByLabelText('Label'), 'Mixed up');

    await user.type(within(dialog).getByLabelText('Address'), ETH_ADDRESS);
    await user.click(save(dialog));
    expect(within(dialog).getByText('Enter a valid Solana address.')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('radio', { name: 'Ethereum' }));
    await user.clear(within(dialog).getByLabelText('Address'));
    await user.type(within(dialog).getByLabelText('Address'), SOL_ADDRESS);
    await user.click(save(dialog));
    expect(within(dialog).getByText('Enter a valid Ethereum address.')).toBeInTheDocument();
    expect(sentBodies(fetchMock)).toHaveLength(0);
  });

  it('says a wallet already on the board is already there', async () => {
    const user = userEvent.setup();
    setup({
      [URLS.create]: jsonResponse(409, { error: 'wallet_exists', details: 'That wallet is already on the board.' }),
    });
    const dialog = await openSheet(user);
    await user.type(within(dialog).getByLabelText('Label'), 'Again');
    await user.type(within(dialog).getByLabelText('Address'), SOL_ADDRESS);

    await user.click(save(dialog));

    expect(await within(dialog).findByText('That wallet is already on the board.')).toBeInTheDocument();
    expect(screen.queryByText('Wallet added')).not.toBeInTheDocument();
    // Editing the address clears the old answer.
    await user.type(within(dialog).getByLabelText('Address'), 'x');
    expect(within(dialog).queryByText('That wallet is already on the board.')).not.toBeInTheDocument();
  });

  it('shows the server’s refusal of a secret in the same words, empties the field and stops Save', async () => {
    const user = userEvent.setup();
    const { fetchMock } = setup({ [URLS.create]: jsonResponse(400, { error: 'looks_like_secret' }) });
    const dialog = await openSheet(user);
    await user.type(within(dialog).getByLabelText('Label'), 'Sneaky');
    const address = within(dialog).getByLabelText('Address');
    await user.type(address, SOL_ADDRESS);

    await user.click(save(dialog));

    expect(await within(dialog).findByText(SECRET_ERROR)).toBeInTheDocument();
    expect(address).toHaveValue('');
    expect(address).toBeInvalid();
    expect(save(dialog)).toBeDisabled();
    expect(document.body.innerHTML).not.toContain(SOL_ADDRESS);
    // Nothing more can be sent until the owner pastes a public address.
    fireEvent.submit(dialog.querySelector('form')!);
    expect(requestsTo(fetchMock, URLS.create)).toHaveLength(1);
    await user.click(address);
    await user.paste(ETH_ADDRESS);
    expect(address).toHaveValue(ETH_ADDRESS);
    expect(within(dialog).queryByText(SECRET_ERROR)).not.toBeInTheDocument();
    expect(save(dialog)).toBeEnabled();
  });

  it('shows a server message about the address next to it', async () => {
    const user = userEvent.setup();
    setup({
      [URLS.create]: jsonResponse(400, {
        error: 'validation',
        issues: [{ path: ['address'], message: 'Enter a valid Solana address.' }],
      }),
    });
    const dialog = await openSheet(user);
    await user.type(within(dialog).getByLabelText('Label'), 'Odd');
    await user.type(within(dialog).getByLabelText('Address'), SOL_ADDRESS);

    await user.click(save(dialog));

    expect(await within(dialog).findByText('Enter a valid Solana address.')).toBeInTheDocument();
  });

  it('says it is offline when the request cannot be made', async () => {
    const user = userEvent.setup();
    setup({ [URLS.create]: new Error('offline') as never });
    const dialog = await openSheet(user);
    await user.type(within(dialog).getByLabelText('Label'), 'Main');
    await user.type(within(dialog).getByLabelText('Address'), SOL_ADDRESS);

    await user.click(save(dialog));

    expect(await within(dialog).findByText('You’re offline. Try again when you’re back online.')).toBeInTheDocument();
  });

  it('sends one request when Save is tapped twice before the sheet re-renders', async () => {
    const user = userEvent.setup();
    const pending = deferred();
    const { fetchMock } = setup({ [URLS.create]: () => pending.promise });
    const dialog = await openSheet(user);
    await user.type(within(dialog).getByLabelText('Label'), 'Main');
    await user.type(within(dialog).getByLabelText('Address'), SOL_ADDRESS);

    const form = dialog.querySelector('form')!;
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });

    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Saving…' })).toBeDisabled());
    expect(requestsTo(fetchMock, URLS.create)).toHaveLength(1);
    pending.resolve(jsonResponse(201, SOL_WALLET));
    expect(await screen.findByText('Wallet added')).toBeInTheDocument();
  });
});

describe('AddWalletSheet secret guard', () => {
  it('refuses a seed phrase typed or pasted into the label: field cleared, error shown, Save off, no request', async () => {
    const user = userEvent.setup();
    const { fetchMock } = setup();
    const dialog = await openSheet(user);
    const label = within(dialog).getByLabelText('Label');
    await user.type(within(dialog).getByLabelText('Address'), SOL_ADDRESS);
    const phrase = 'cat dog fox cow ant bee eel elk emu hen owl pig';

    // The 12th word is caught at its first letter: the field is empty before the phrase is finished.
    await user.type(label, phrase.slice(0, -2));

    expect(label).toHaveValue('');
    expect(within(dialog).getByText(SECRET_ERROR)).toBeInTheDocument();
    expect(label).toBeInvalid();
    expect(save(dialog)).toBeDisabled();
    expect(document.body.innerHTML).not.toContain('cat dog');
    fireEvent.submit(dialog.querySelector('form')!);
    expect(sentBodies(fetchMock)).toHaveLength(0);

    // The refusal ends when a name is typed, and a paste is caught as well.
    await user.type(label, 'Main');
    expect(label).toHaveValue('Main');
    expect(within(dialog).queryByText(SECRET_ERROR)).not.toBeInTheDocument();
    expect(save(dialog)).toBeEnabled();
    await user.clear(label);
    await user.click(label);
    await user.paste(phrase);
    expect(label).toHaveValue('');
    expect(within(dialog).getByText(SECRET_ERROR)).toBeInTheDocument();
    expect(sentBodies(fetchMock)).toHaveLength(0);
  });

  it('refuses a seed phrase pasted into the address: field cleared, error shown, Save off, no request', async () => {
    const user = userEvent.setup();
    const { fetchMock } = setup();
    const dialog = await openSheet(user);
    await user.type(within(dialog).getByLabelText('Label'), 'Main');
    const address = within(dialog).getByLabelText('Address');
    const requestsBefore = fetchMock.mock.calls.length;

    await user.click(address);
    await user.paste(PHRASE);

    expect(address).toHaveValue('');
    expect(within(dialog).getByText(SECRET_ERROR)).toBeInTheDocument();
    expect(address).toBeInvalid();
    expect(save(dialog)).toBeDisabled();
    // Nothing of it is left on screen, in the field or anywhere else.
    expect(document.body.textContent).not.toContain('witch collapse');
    expect(document.body.innerHTML).not.toContain('witch collapse');
    // Submitting by the keyboard does nothing either.
    fireEvent.submit(dialog.querySelector('form')!);
    expect(fetchMock.mock.calls).toHaveLength(requestsBefore);
    expect(sentBodies(fetchMock)).toHaveLength(0);
    expect(requestsTo(fetchMock, URLS.create)).toHaveLength(0);
  });

  it('refuses a hex private key typed, and one pasted, as it does a phrase', async () => {
    const user = userEvent.setup();
    const { fetchMock } = setup();
    const dialog = await openSheet(user);
    await user.click(within(dialog).getByRole('radio', { name: 'Ethereum' }));
    const address = within(dialog).getByLabelText('Address');

    await user.type(address, HEX_KEY);

    expect(address).toHaveValue('');
    expect(within(dialog).getByText(SECRET_ERROR)).toBeInTheDocument();
    expect(save(dialog)).toBeDisabled();
    expect(sentBodies(fetchMock)).toHaveLength(0);

    await user.click(address);
    await user.paste(HEX_KEY);

    expect(address).toHaveValue('');
    expect(within(dialog).getByText(SECRET_ERROR)).toBeInTheDocument();
    expect(save(dialog)).toBeDisabled();
    expect(sentBodies(fetchMock)).toHaveLength(0);
  });

  it.each([
    ['12 words', PHRASE],
    ['24 words', `${PHRASE} ${PHRASE}`],
  ])('keeps the refusal up while a %s phrase is typed to its last letter', async (_, phrase) => {
    const user = userEvent.setup();
    const { fetchMock } = setup();
    const dialog = await openSheet(user);
    await user.type(within(dialog).getByLabelText('Label'), 'Main');
    const address = within(dialog).getByLabelText('Address');

    await user.type(address, phrase);

    expect(address).toHaveValue('');
    expect(within(dialog).getByText(SECRET_ERROR)).toBeInTheDocument();
    expect(save(dialog)).toBeDisabled();
    expect(document.body.textContent).not.toContain('least');
    fireEvent.submit(dialog.querySelector('form')!);
    expect(sentBodies(fetchMock)).toHaveLength(0);
  });

  it.each([
    ['a seed phrase', PHRASE],
    ['a hex key', HEX_KEY],
    ['a bare hex key', HEX_KEY.slice(2)],
  ])('empties a field holding an address when %s is pasted into it', async (_, secret) => {
    const user = userEvent.setup();
    const { fetchMock } = setup();
    const dialog = await openSheet(user);
    await user.type(within(dialog).getByLabelText('Label'), 'Main');
    const address = within(dialog).getByLabelText('Address');
    await user.type(address, SOL_ADDRESS);
    expect(address).toHaveValue(SOL_ADDRESS);

    await user.click(address);
    await user.paste(secret);

    expect(address).toHaveValue('');
    expect(within(dialog).getByText(SECRET_ERROR)).toBeInTheDocument();
    expect(save(dialog)).toBeDisabled();
    expect(document.body.innerHTML).not.toContain(SOL_ADDRESS);
    expect(sentBodies(fetchMock)).toHaveLength(0);
  });

  it.each([
    ['an address then a phrase, no space', `${SOL_ADDRESS}${PHRASE}`],
    ['an address then a phrase', `${SOL_ADDRESS} ${PHRASE}`],
    ['an address then a hex key', `${ETH_ADDRESS}${HEX_KEY}`],
    ['an x then a hex key', `x${HEX_KEY.slice(2)}`],
  ])('empties the field when its value becomes %s by any other means than a paste', async (_, value) => {
    const user = userEvent.setup();
    const { fetchMock } = setup();
    const dialog = await openSheet(user);
    const address = within(dialog).getByLabelText('Address');

    fireEvent.change(address, { target: { value } });

    expect(address).toHaveValue('');
    expect(within(dialog).getByText(SECRET_ERROR)).toBeInTheDocument();
    expect(save(dialog)).toBeDisabled();
    expect(sentBodies(fetchMock)).toHaveLength(0);
  });

  it('lets the owner go on with the public address after the refusal', async () => {
    const user = userEvent.setup();
    const { fetchMock } = setup({ [URLS.create]: jsonResponse(201, SOL_WALLET) });
    const dialog = await openSheet(user);
    await user.type(within(dialog).getByLabelText('Label'), 'Main');
    await user.click(within(dialog).getByLabelText('Address'));
    await user.paste(PHRASE);
    expect(save(dialog)).toBeDisabled();

    // Keys typed after the refusal are dropped, so what is left of a phrase cannot pile up; a paste gets through.
    await user.type(within(dialog).getByLabelText('Address'), 'abc');
    expect(within(dialog).getByLabelText('Address')).toHaveValue('');
    expect(within(dialog).getByText(SECRET_ERROR)).toBeInTheDocument();
    await user.paste(SOL_ADDRESS);

    expect(within(dialog).queryByText(SECRET_ERROR)).not.toBeInTheDocument();
    expect(save(dialog)).toBeEnabled();
    await user.click(save(dialog));
    expect(await screen.findByText('Wallet added')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.create)).toEqual([{ label: 'Main', family: 'solana', address: SOL_ADDRESS }]);
    expect(JSON.stringify(fetchMock.mock.calls)).not.toContain('witch');
  });

  it('never logs what was pasted', async () => {
    const user = userEvent.setup();
    const logs = [
      vi.spyOn(console, 'log'),
      vi.spyOn(console, 'error'),
      vi.spyOn(console, 'warn'),
      vi.spyOn(console, 'info'),
    ];
    setup();
    const dialog = await openSheet(user);
    await user.click(within(dialog).getByLabelText('Address'));

    await user.paste(PHRASE);

    for (const log of logs) expect(JSON.stringify(log.mock.calls)).not.toContain('witch');
  });
});
