import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MotionConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../../components/Toast';
import { CurrencyProvider } from '../../../lib/currency';
import { createQueryClient } from '../../../lib/queryClient';
import { deferred, jsonResponse, mockApi, requestsTo, type Route } from '../../../test-utils';
import { CATEGORIES } from '../../money/settings/settingsFixtures';
import { AZN_ACCOUNT, MONTH, monthBill, NOW, URLS, USD_ACCOUNT } from '../monthFixtures';
import { OneOffBillSheet } from './OneOffBillSheet';

// "Now" is Tuesday 2026-12-08 in Baku.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const CREATE = (month: string) => `POST /api/expenses/months/${month}/bills`;

function setup(month: string, answer: Route = jsonResponse(201, monthBill({ billId: null, name: 'Plumber' }))) {
  const fetchMock = mockApi({
    [URLS.categories]: jsonResponse(200, CATEGORIES),
    [URLS.accounts]: jsonResponse(200, [USD_ACCOUNT, AZN_ACCOUNT]),
    [CREATE(month)]: answer,
  });
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retry: false } });
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <CurrencyProvider>
        <MotionConfig reducedMotion="user">
          <ToastProvider>
            <OneOffBillSheet month={month} open onClose={onClose} />
          </ToastProvider>
        </MotionConfig>
      </CurrencyProvider>
    </QueryClientProvider>,
  );
  return { fetchMock, onClose, client };
}

async function openDialog(name: string) {
  const dialog = await screen.findByRole('dialog', { name });
  await within(dialog).findByLabelText('Category');
  return dialog;
}

async function fillPlumber(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) {
  await user.type(within(dialog).getByLabelText('Name'), 'Plumber');
  await user.type(within(dialog).getByLabelText('Amount'), '60');
  await user.selectOptions(within(dialog).getByLabelText('Currency'), 'AZN');
  await user.selectOptions(within(dialog).getByLabelText('Category'), 'cat-subscriptions');
}

describe('OneOffBillSheet', () => {
  it('adds a bill for this month only', async () => {
    const user = userEvent.setup();
    const { fetchMock, onClose, client } = setup(MONTH);
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const dialog = await openDialog('Add a bill for December');
    expect(within(dialog).getByLabelText('Due date')).toHaveValue('2026-12-08');
    expect(within(dialog).getByLabelText('Due date')).toHaveAttribute('min', '2026-12-01');
    expect(within(dialog).getByLabelText('Due date')).toHaveAttribute('max', '2026-12-31');
    await fillPlumber(user, dialog);
    fireEvent.change(within(dialog).getByLabelText('Due date'), { target: { value: '2026-12-20' } });

    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    expect(await screen.findByText('Bill added to December')).toBeInTheDocument();
    expect(requestsTo(fetchMock, CREATE(MONTH))).toEqual([
      {
        id: expect.any(String),
        name: 'Plumber',
        amount: '60.00',
        currency: 'AZN',
        categoryId: 'cat-subscriptions',
        accountId: null,
        dueDate: '2026-12-20',
      },
    ]);
    expect(onClose).toHaveBeenCalled();
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual(
      expect.arrayContaining([['bills-month', MONTH], ['home']]),
    );
  });

  it('starts on the month’s first day in another month', async () => {
    setup('2027-01');

    const dialog = await openDialog('Add a bill for January');

    expect(within(dialog).getByLabelText('Due date')).toHaveValue('2027-01-01');
    expect(within(dialog).getByLabelText('Due date')).toHaveAttribute('max', '2027-01-31');
  });

  it('shows Pick a day in December. under Due date for not_in_month, and keeps the sheet open', async () => {
    const user = userEvent.setup();
    const { onClose } = setup(MONTH, jsonResponse(400, { error: 'not_in_month' }));
    const dialog = await openDialog('Add a bill for December');
    await fillPlumber(user, dialog);

    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    const message = await within(dialog).findByText('Pick a day in December.');
    expect(within(dialog).getByLabelText('Due date')).toHaveAccessibleDescription(message.textContent!);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('asks for a day in the month before sending a date from another one', async () => {
    const user = userEvent.setup();
    const { fetchMock } = setup(MONTH);
    const dialog = await openDialog('Add a bill for December');
    await fillPlumber(user, dialog);
    fireEvent.change(within(dialog).getByLabelText('Due date'), { target: { value: '2027-01-03' } });

    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    expect(within(dialog).getByText('Pick a day in December.')).toBeInTheDocument();
    expect(requestsTo(fetchMock, CREATE(MONTH))).toHaveLength(0);
  });

  it('checks the name and category before sending, and lets the amount stay empty', async () => {
    const user = userEvent.setup();
    const { fetchMock } = setup(MONTH);
    const dialog = await openDialog('Add a bill for December');

    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    expect(within(dialog).getByText('Enter a name.')).toBeInTheDocument();
    expect(within(dialog).queryByText('Enter an amount like 100.00.')).not.toBeInTheDocument();
    expect(within(dialog).getByText('Pick a category.')).toBeInTheDocument();
    expect(requestsTo(fetchMock, CREATE(MONTH))).toHaveLength(0);
  });

  it('says Adding bill… while it sends', async () => {
    const user = userEvent.setup();
    const sent = deferred();
    setup(MONTH, () => sent.promise);
    const dialog = await openDialog('Add a bill for December');
    await fillPlumber(user, dialog);

    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    expect(await within(dialog).findByRole('button', { name: 'Adding bill…' })).toBeDisabled();
    sent.resolve(jsonResponse(201, monthBill({ billId: null, name: 'Plumber' })));
    expect(await screen.findByText('Bill added to December')).toBeInTheDocument();
  });

  it('keeps the sheet open with a message when adding fails', async () => {
    const user = userEvent.setup();
    const { onClose } = setup(MONTH, jsonResponse(500, { error: 'internal' }));
    const dialog = await openDialog('Add a bill for December');
    await fillPlumber(user, dialog);

    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Couldn’t save. Try again.');
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Add bill' })).toBeEnabled());
    expect(onClose).not.toHaveBeenCalled();
  });

  it('sends the same id when a failed add is tried again, and a new one after id_conflict', async () => {
    const user = userEvent.setup();
    const answers = [
      jsonResponse(500, { error: 'internal' }),
      jsonResponse(409, { error: 'id_conflict' }),
      jsonResponse(201, monthBill({ billId: null, name: 'Plumber' })),
    ];
    const { fetchMock } = setup(MONTH, () => answers.shift()!);
    const dialog = await openDialog('Add a bill for December');
    await fillPlumber(user, dialog);

    const failures = [
      'Couldn’t save. Try again.',
      'An earlier try may have been saved. Check the list, then save again.',
    ];
    for (const message of failures) {
      await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));
      expect(await within(dialog).findByText(message)).toBeInTheDocument();
    }
    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));
    expect(await screen.findByText('Bill added to December')).toBeInTheDocument();

    const ids = requestsTo(fetchMock, CREATE(MONTH)).map((body) => (body as { id: string }).id);
    expect(ids).toHaveLength(3);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });
});
