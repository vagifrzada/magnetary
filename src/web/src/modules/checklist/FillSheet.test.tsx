import type { DayView } from '@magnetary/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MotionConfig } from 'motion/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/Toast';
import { createQueryClient } from '../../lib/queryClient';
import { deferred, jsonResponse, mockApi, requestsTo } from '../../test-utils';
import { dayItem } from './checklistFixtures';
import { FillSheet } from './FillSheet';
import { CHORES, MORNING, NOW } from './templates/templateFixtures';

const DATE = '2026-12-12';
const TEMPLATES = 'GET /api/checklist/templates';
const FILL = `POST /api/checklist/days/${DATE}/fill`;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function renderSheet() {
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retry: false } });
  const onClose = vi.fn();
  const sheet = (open: boolean) => (
    <QueryClientProvider client={client}>
      <MotionConfig reducedMotion="user">
        <ToastProvider>
          <MemoryRouter>
            <FillSheet date={DATE} open={open} onClose={onClose} />
          </MemoryRouter>
        </ToastProvider>
      </MotionConfig>
    </QueryClientProvider>
  );
  const view = render(sheet(true));
  return { ...view, client, onClose, dismiss: () => view.rerender(sheet(false)) };
}

const filled = (added: number): { added: number; day: DayView } => ({
  added,
  day: { date: DATE, items: [dayItem('i-stretch', 'Stretch', { templateItemId: 'ti-stretch' })], note: '' },
});

describe('FillSheet', () => {
  it('lists the templates with their schedule, size and switch', async () => {
    mockApi({ [TEMPLATES]: jsonResponse(200, [MORNING, CHORES]) });
    renderSheet();

    expect(screen.getByRole('dialog', { name: 'Fill from template' })).toBeInTheDocument();
    const morning = await screen.findByRole('button', { name: /Morning routine/ });
    expect(morning).toBeEnabled();
    expect(within(morning).getByText('Every day · 2 items')).toBeInTheDocument();
    const chores = screen.getByRole('button', { name: /Weekend chores/ });
    expect(within(chores).getByText('Weekends · 1 item · Off')).toBeInTheDocument();
  });

  it('fills from the chosen template and says how many came', async () => {
    const user = userEvent.setup();
    const fills = [filled(2), filled(0)];
    const fetchMock = mockApi({
      [TEMPLATES]: jsonResponse(200, [MORNING]),
      [FILL]: () => jsonResponse(200, fills.shift()),
    });
    const { client, onClose } = renderSheet();
    client.setQueryData(['day', DATE], { date: DATE, items: [], note: '' } satisfies DayView);
    const invalidate = vi.spyOn(client, 'invalidateQueries');

    await user.click(await screen.findByRole('button', { name: /Morning routine/ }));

    expect(await screen.findByText('Filled from Morning routine.')).toBeInTheDocument();
    expect(requestsTo(fetchMock, FILL)).toEqual([{ templateId: 't-morning' }]);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(client.getQueryData<DayView>(['day', DATE])?.items).toHaveLength(1);
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toContainEqual(['home']);

    await user.click(screen.getByRole('button', { name: /Morning routine/ }));

    expect(await screen.findByText('Nothing new to add from Morning routine.')).toBeInTheDocument();
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('keeps the sheet open and says so when filling fails', async () => {
    const user = userEvent.setup();
    mockApi({
      [TEMPLATES]: jsonResponse(200, [MORNING]),
      [FILL]: jsonResponse(500, { error: 'internal' }),
    });
    const { onClose } = renderSheet();

    await user.click(await screen.findByRole('button', { name: /Morning routine/ }));

    expect(await screen.findByText('Couldn’t fill from the template. Try again.')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: /Morning routine/ })).toBeEnabled());
  });

  it('still says how the fill went when the sheet is dismissed while it runs', async () => {
    const user = userEvent.setup();
    const answer = deferred();
    mockApi({ [TEMPLATES]: jsonResponse(200, [MORNING]), [FILL]: () => answer.promise });
    const { client, dismiss } = renderSheet();
    await user.click(await screen.findByRole('button', { name: /Morning routine/ }));

    dismiss();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    answer.resolve(jsonResponse(200, filled(1)));

    expect(await screen.findByText('Filled from Morning routine.')).toBeInTheDocument();
    expect(client.getQueryData<DayView>(['day', DATE])?.items).toHaveLength(1);
  });

  it('still says so when a fill fails after the sheet is dismissed', async () => {
    const user = userEvent.setup();
    const answer = deferred();
    mockApi({ [TEMPLATES]: jsonResponse(200, [MORNING]), [FILL]: () => answer.promise });
    const { dismiss } = renderSheet();
    await user.click(await screen.findByRole('button', { name: /Morning routine/ }));

    dismiss();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    answer.resolve(jsonResponse(500, { error: 'internal' }));

    expect(await screen.findByText('Couldn’t fill from the template. Try again.')).toBeInTheDocument();
  });

  it('points to the Templates page when there are none', async () => {
    mockApi({ [TEMPLATES]: jsonResponse(200, []) });
    renderSheet();

    expect(await screen.findByText('No templates yet.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add a template' })).toHaveAttribute('href', '/checklist/templates');
  });

  it('says so, with a retry, when the templates cannot be loaded', async () => {
    mockApi({ [TEMPLATES]: jsonResponse(500, { error: 'internal' }) });
    renderSheet();

    expect(await screen.findByText('Couldn’t load the templates.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
