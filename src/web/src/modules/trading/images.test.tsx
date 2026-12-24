import type { TradeView } from '@magnetary/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/Toast';
import { createQueryClient } from '../../lib/queryClient';
import { jsonResponse } from '../../test-utils';
import { TradeSheet } from './TradeSheet';

beforeAll(() => {
  // jsdom draws nothing, so it has neither of these.
  URL.createObjectURL = () => 'blob:image';
  URL.revokeObjectURL = () => undefined;
  HTMLDialogElement.prototype.showModal = function show() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
  };
});

const png = (name: string) => new File([name], `${name}.png`, { type: 'image/png' });

function open(trade: TradeView | null, answer: (call: string) => Response) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push(`${init.method} ${url.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '<id>')}`);
    return answer(calls.at(-1)!);
  });
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={createQueryClient()}>
      <ToastProvider>
        <TradeSheet open date="2026-12-08" today="2026-12-08" coins={[]} trade={trade} onClose={onClose} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { calls, onClose };
}

it('saves the trade once and goes on with the screenshots that are missing', async () => {
  let down = true;
  const { calls, onClose } = open(null, (call) =>
    call.includes('/images/') && calls.length > 2 && down
      ? jsonResponse(503, { error: 'storage_unavailable' })
      : jsonResponse(201, {}),
  );
  fireEvent.change(screen.getByLabelText('Coin'), { target: { value: 'btc' } });
  fireEvent.change(screen.getByLabelText('How much you made'), { target: { value: '12.50' } });
  fireEvent.paste(document.body, { clipboardData: { files: [png('one')], types: ['Files'] } });
  await screen.findByRole('button', { name: 'Open Screenshot 1 of 1' });
  fireEvent.change(screen.getByLabelText(/Add image/), { target: { files: [png('two')] } });
  await screen.findByRole('button', { name: 'Open Screenshot 2 of 2' });

  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  // The query client tries a failed change once only.
  await screen.findByText('The result is saved, but not all of its screenshots. Save again to retry.');
  expect(onClose).not.toHaveBeenCalled();
  down = false;
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  const [trades, image] = ['/api/trading/trades', '/api/trading/trades/<id>/images/<id>'];
  expect(calls).toEqual([`POST ${trades}`, `PUT ${image}`, `PUT ${image}`, `PATCH ${trades}/<id>`, `PUT ${image}`]);
});

it('takes a removed screenshot off when the edit is saved, and opens one without closing the sheet on Escape', async () => {
  const ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];
  const trade: TradeView = {
    ...{ id: '33333333-3333-4333-8333-333333333333', date: '2026-12-08', symbol: 'BTC', side: 'long', note: '' },
    ...{ pnlMinor: 1250, feeMinor: 0, netMinor: 1250, marginMinor: null, leverage: null, imageIds: ids },
  };
  const { calls, onClose } = open(trade, (call) =>
    call.startsWith('GET') ? new Response(png('one')) : jsonResponse(200, {}),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Open Screenshot 1 of 2' }));
  const viewer = screen.getByRole('dialog', { name: 'Screenshot 1 of 2' });
  fireEvent.keyDown(viewer, { key: 'ArrowRight' });
  expect(viewer).toHaveAccessibleName('Screenshot 2 of 2');
  fireEvent.keyDown(viewer, { key: 'Escape' });
  expect(onClose).not.toHaveBeenCalled();
  fireEvent(viewer, new Event('cancel', { cancelable: true }));
  expect(viewer).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Remove Screenshot 1 of 2' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(calls.filter((call) => !call.startsWith('GET'))).toEqual([
    'PATCH /api/trading/trades/<id>',
    'DELETE /api/trading/images/<id>',
  ]);
});
