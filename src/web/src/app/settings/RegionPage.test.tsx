import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/Toast';
import { MeProvider } from '../../lib/me';
import { createQueryClient } from '../../lib/queryClient';
import { jsonResponse, ME_FIXTURE, mockApi, requestsTo } from '../../test-utils';
import { RegionPage } from './RegionPage';

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderRegion() {
  return render(
    <MeProvider me={ME_FIXTURE}>
      <QueryClientProvider client={createQueryClient()}>
        <ToastProvider>
          <MemoryRouter>
            <RegionPage />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
    </MeProvider>,
  );
}

const GANJA = { name: 'Ganja', latitude: 40.68, longitude: 46.36, timeZone: 'Asia/Baku' };

describe('the Region page', () => {
  it('says the weather city is found automatically, and picking a city turns that off', async () => {
    const fetchMock = mockApi({
      'GET /api/weather/places?q=Ganja': jsonResponse(200, { places: [{ ...GANJA, label: 'Ganja, Azerbaijan' }] }),
      'PATCH /api/account/settings': jsonResponse(200, {
        settings: { ...ME_FIXTURE.settings, weather: GANJA, weatherAuto: false },
        timeZone: 'Asia/Baku',
        defaults: ME_FIXTURE.defaults,
      }),
    });
    const user = userEvent.setup();
    renderRegion();

    expect(screen.getByText('Found from your internet connection.')).toBeInTheDocument();
    expect(screen.getByText('Set from this device’s clock. It follows you when you travel.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Choose a city instead' }));
    await user.type(screen.getByLabelText('Search cities'), 'Ganja');
    await user.click(await screen.findByRole('button', { name: 'Ganja, Azerbaijan' }));

    await waitFor(() => expect(screen.getByText('You chose this city.')).toBeInTheDocument());
    expect(requestsTo(fetchMock, 'PATCH /api/account/settings')).toEqual([{ weather: GANJA, weatherAuto: false }]);
    expect(screen.getByRole('button', { name: 'Use my location' })).toBeInTheDocument();
  });
});
