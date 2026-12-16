import {
  HOME_TILES,
  WEATHER_TILES,
  type HomeLayout,
  type HomeView,
  type TileId,
  type TileResult,
} from '@magnetary/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MotionConfig } from 'motion/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CurrencySwitch } from '../../components/CurrencySwitch';
import { RollingNumber } from '../../components/RollingNumber';
import { TileFrame } from '../../components/Tile';
import { ToastProvider } from '../../components/Toast';
import { CurrencyProvider } from '../../lib/currency';
import { MeProvider } from '../../lib/me';
import { createQueryClient } from '../../lib/queryClient';
import { ratesMissingError } from '../../lib/sheetErrors';
import { deferred, emptyHomeView, jsonResponse, ME_FIXTURE, mockApi, requestsTo } from '../../test-utils';
import { ModulesProvider, tileSpecs } from '../context';
import { webModules } from '../index';
import { defineTile, type TileSpec, type WebModule } from '../types';
import { HomePage } from './HomePage';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-08T09:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Data = { minor: number };

function box(id: string, title: string, order: number, size: TileSpec['size']): TileSpec {
  return defineTile<Data>({
    id,
    title,
    order,
    size,
    Component: ({ data, currency, today }) => (
      <TileFrame title={title} tone="teal">
        <RollingNumber minor={data.minor} currency={currency} />
        <span>{today}</span>
      </TileFrame>
    ),
  });
}

const ALPHA = box('alpha-tile', 'Alpha', 10, 'wide');
const BETA = box('beta-tile', 'Beta', 20, 'half');
const GAMMA = box('gamma-tile', 'Gamma', 30, 'tall');
// Registered, but the server sent nothing for it.
const DELTA = box('delta-tile', 'Delta', 25, 'half');
const MODULES: WebModule[] = [{ id: 'dummy', routes: [], tiles: [GAMMA, DELTA, BETA, ALPHA] }];

const ok = (minor: number): TileResult => ({ ok: true, data: { minor } });
const URL_USD = 'GET /api/home?currency=USD';
const URL_AZN = 'GET /api/home?currency=AZN';

function view(over: Partial<HomeView> = {}): HomeView {
  return {
    today: '2026-12-08',
    currency: 'USD',
    tiles: { 'alpha-tile': ok(100000), 'beta-tile': ok(200000), 'gamma-tile': ok(300000) },
    ...over,
  };
}

function renderHome(modules: readonly WebModule[] = MODULES, home: HomeLayout = ME_FIXTURE.settings.home) {
  const client = createQueryClient();
  // Retries would only slow the error tests down.
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retry: false } });
  return render(
    <MeProvider me={{ ...ME_FIXTURE, settings: { ...ME_FIXTURE.settings, home } }}>
      <QueryClientProvider client={client}>
        <CurrencyProvider>
          <MotionConfig reducedMotion="user">
            <ModulesProvider modules={modules}>
              <ToastProvider>
                <MemoryRouter>
                  <CurrencySwitch />
                  <HomePage />
                </MemoryRouter>
              </ToastProvider>
            </ModulesProvider>
          </MotionConfig>
        </CurrencyProvider>
      </QueryClientProvider>
    </MeProvider>,
  );
}

const tile = (name: string) => screen.findByRole('region', { name });

describe('HomePage', () => {
  it('shows each tile the server sent, in order, at its size', async () => {
    mockApi({ [URL_USD]: jsonResponse(200, view()) });
    renderHome();

    await tile('Alpha');
    expect(screen.getByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
    expect(
      screen.getAllByRole('region').map((region) => within(region).getAllByRole('heading')[0]!.textContent),
    ).toEqual(['Alpha', 'Beta', 'Gamma']);
    const cell = (name: string) => screen.getByRole('region', { name }).parentElement!;
    expect(cell('Alpha')).toHaveClass('col-span-2');
    expect(cell('Beta')).not.toHaveClass('col-span-2');
    expect(cell('Beta')).not.toHaveClass('row-span-2');
    expect(cell('Gamma')).toHaveClass('row-span-2');
    expect(within(screen.getByRole('region', { name: 'Alpha' })).getByLabelText('$1,000.00')).toBeInTheDocument();
    expect(screen.queryByText('Delta')).not.toBeInTheDocument();
  });

  it('leaves out the tiles the person turned off and puts the ones they placed first, in their order', async () => {
    // Gamma is placed first and Beta off; Alpha was never placed, so it follows by its own order.
    const home: HomeLayout = { hidden: ['beta-tile' as TileId], order: ['gamma-tile' as TileId] };
    mockApi({
      [URL_USD]: jsonResponse(200, view()),
      // The server answers the locate call with the settings it holds, this layout included.
      'POST /api/account/locate': jsonResponse(200, {
        settings: { ...ME_FIXTURE.settings, home },
        timeZone: ME_FIXTURE.timeZone,
        defaults: ME_FIXTURE.defaults,
      }),
    });
    renderHome(MODULES, home);

    await tile('Alpha');
    expect(
      screen.getAllByRole('region').map((region) => within(region).getAllByRole('heading')[0]!.textContent),
    ).toEqual(['Gamma', 'Alpha']);
  });

  it('shows plain placeholder tiles at each size, and the page busy, while Home loads', async () => {
    const home = deferred();
    mockApi({ [URL_USD]: () => home.promise });
    const { container } = renderHome();

    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    const cells = [...container.querySelectorAll('[data-tile-placeholder]')];
    expect(cells).toHaveLength(4);
    expect(cells.map((cell) => [cell.classList.contains('col-span-2'), cell.classList.contains('row-span-2')])).toEqual(
      [
        [true, false],
        [false, false],
        [false, false],
        [false, true],
      ],
    );
    expect(cells[0]).toHaveClass('bg-white');

    home.resolve(jsonResponse(200, view()));

    await tile('Alpha');
    await waitFor(() => expect(container.querySelector('[aria-busy="true"]')).toBeNull());
  });

  it('shows Couldn’t load in a failed tile, keeps the others, and Try again asks again', async () => {
    const user = userEvent.setup();
    let calls = 0;
    const fetchMock = mockApi({
      [URL_USD]: () =>
        jsonResponse(
          200,
          view({
            tiles: { ...view().tiles, 'beta-tile': ++calls === 1 ? { ok: false, error: 'failed' } : ok(250000) },
          }),
        ),
    });
    renderHome();

    const failed = await tile('Beta');
    expect(within(failed).getByText('Couldn’t load this tile.')).toBeInTheDocument();
    expect(within(await tile('Alpha')).getByLabelText('$1,000.00')).toBeInTheDocument();
    expect(within(await tile('Gamma')).getByLabelText('$3,000.00')).toBeInTheDocument();

    await user.click(within(failed).getByRole('button', { name: 'Try again' }));

    expect(await screen.findByLabelText('$2,500.00')).toBeInTheDocument();
    expect(screen.queryByText('Couldn’t load this tile.')).not.toBeInTheDocument();
    expect(requestsTo(fetchMock, URL_USD)).toHaveLength(2);
  });

  it('shows Couldn’t load in a tile whose component throws, keeps the others, and recovers on Try again', async () => {
    const user = userEvent.setup();
    // React logs the error it hands to the boundary.
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const BROKEN = defineTile<Data>({
      id: 'beta-tile',
      title: 'Beta',
      order: 20,
      size: 'half',
      Component: ({ data }) => {
        if (data.minor === 200000) throw new Error('unexpected data shape');
        return <TileFrame title="Beta">{data.minor}</TileFrame>;
      },
    });
    let calls = 0;
    const fetchMock = mockApi({
      [URL_USD]: () =>
        jsonResponse(200, view({ tiles: { ...view().tiles, 'beta-tile': ok(++calls === 1 ? 200000 : 250000) } })),
    });
    renderHome([{ id: 'dummy', routes: [], tiles: [ALPHA, BROKEN, GAMMA] }]);

    const failed = await tile('Beta');
    expect(within(failed).getByText('Couldn’t load this tile.')).toBeInTheDocument();
    expect(within(await tile('Alpha')).getByLabelText('$1,000.00')).toBeInTheDocument();
    expect(within(await tile('Gamma')).getByLabelText('$3,000.00')).toBeInTheDocument();
    expect(screen.queryByText('Couldn’t load Home.')).not.toBeInTheDocument();

    await user.click(within(failed).getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('250000')).toBeInTheDocument();
    expect(screen.queryByText('Couldn’t load this tile.')).not.toBeInTheDocument();
    expect(requestsTo(fetchMock, URL_USD)).toHaveLength(2);
  });

  it('retries a tile whose component threw when Try again brings back the same data', async () => {
    const user = userEvent.setup();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // The tile throws until something outside its data (here, a flag) changes, so the refetch brings equal data.
    let broken = true;
    const FLAKY = defineTile<Data>({
      id: 'beta-tile',
      title: 'Beta',
      order: 20,
      size: 'half',
      Component: ({ data }) => {
        if (broken) throw new Error('not ready');
        return <TileFrame title="Beta">{data.minor}</TileFrame>;
      },
    });
    const fetchMock = mockApi({ [URL_USD]: () => jsonResponse(200, view()) });
    renderHome([{ id: 'dummy', routes: [], tiles: [ALPHA, FLAKY, GAMMA] }]);

    const failed = await tile('Beta');
    expect(within(failed).getByText('Couldn’t load this tile.')).toBeInTheDocument();
    broken = false;
    await user.click(within(failed).getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('200000')).toBeInTheDocument();
    expect(screen.queryByText('Couldn’t load this tile.')).not.toBeInTheDocument();
    expect(requestsTo(fetchMock, URL_USD)).toHaveLength(2);
  });

  it('shows the rates message in a tile that failed with rates_missing', async () => {
    mockApi({
      [URL_USD]: jsonResponse(
        200,
        view({ tiles: { ...view().tiles, 'beta-tile': { ok: false, error: 'rates_missing' } } }),
      ),
    });
    renderHome();

    expect(within(await tile('Beta')).getByText(ratesMissingError())).toBeInTheDocument();
    expect(screen.queryByText('Couldn’t load this tile.')).not.toBeInTheDocument();
  });

  it('shows one error with Try again when Home cannot load', async () => {
    const user = userEvent.setup();
    let calls = 0;
    mockApi({
      [URL_USD]: () => (++calls === 1 ? jsonResponse(500, { error: 'internal' }) : jsonResponse(200, view())),
    });
    renderHome();

    expect(await screen.findByText('Couldn’t load Home.')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(1);
    expect(screen.queryByRole('region')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    await tile('Alpha');
    expect(screen.queryByText('Couldn’t load Home.')).not.toBeInTheDocument();
  });

  it('keeps the tiles while the other currency loads, in the currency they came in', async () => {
    const user = userEvent.setup();
    const azn = deferred();
    mockApi({ [URL_USD]: jsonResponse(200, view()), [URL_AZN]: () => azn.promise });
    renderHome();
    const alpha = await tile('Alpha');

    await user.click(screen.getByRole('button', { name: 'AZN' }));

    expect(within(alpha).getByLabelText('$1,000.00')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Alpha' })).toBe(alpha);
    azn.resolve(jsonResponse(200, view({ currency: 'AZN', tiles: { ...view().tiles, 'alpha-tile': ok(170000) } })));

    expect(await screen.findByLabelText('1,700.00 ₼')).toBeInTheDocument();
    expect(screen.queryByLabelText('$1,000.00')).not.toBeInTheDocument();
  });

  it('asks again when the Baku date changes and shows no tile of the previous day meanwhile', async () => {
    const next = deferred();
    let calls = 0;
    const fetchMock = mockApi({
      [URL_USD]: () => (++calls === 1 ? jsonResponse(200, view()) : next.promise),
    });
    const { container } = renderHome();
    expect(within(await tile('Alpha')).getByText('2026-12-08')).toBeInTheDocument();

    // The phone wakes up the next morning in Baku.
    vi.setSystemTime(new Date('2026-12-09T05:00:00Z'));
    await waitFor(() => {
      document.dispatchEvent(new Event('visibilitychange'));
      expect(requestsTo(fetchMock, URL_USD)).toHaveLength(2);
    });

    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    expect(screen.queryByText('2026-12-08')).not.toBeInTheDocument();
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    next.resolve(
      jsonResponse(200, view({ today: '2026-12-09', tiles: { ...view().tiles, 'alpha-tile': ok(555500) } })),
    );

    const alpha = await tile('Alpha');
    expect(within(alpha).getByText('2026-12-09')).toBeInTheDocument();
    expect(within(alpha).getByLabelText('$5,555.00')).toBeInTheDocument();
  });
});

describe('HomePage with the app’s own tiles', () => {
  const WEATHER = {
    place: 'Baku',
    temperature: 7,
    feelsLike: 5,
    kind: 'clear',
    label: 'Clear sky',
    isDay: true,
    windKmh: 12,
    humidity: 60,
    high: 9,
    low: 2,
    rainChance: null,
    sunrise: '07:23',
    sunset: '17:12',
    days: [],
    stale: false,
    ageMinutes: 5,
  };

  function realView(tiles: Record<string, TileResult> = {}): HomeView {
    const empty = emptyHomeView('USD');
    return {
      ...empty,
      tiles: {
        ...empty.tiles,
        [HOME_TILES.clock]: { ok: true, data: { timeZone: 'Asia/Baku' } },
        [WEATHER_TILES.now]: { ok: true, data: { weather: WEATHER } },
        ...tiles,
      },
    };
  }

  const cell = (name: string) => screen.getByRole('region', { name }).parentElement!;

  it('lays out the clock as a wide tile and the weather as a panel, in their order among the others', async () => {
    mockApi({ [URL_USD]: jsonResponse(200, realView()) });
    renderHome(webModules);

    await tile('Clock');
    expect(cell('Clock')).toHaveClass('col-span-2');
    expect(cell('Clock')).not.toHaveClass('row-span-2');
    // The panel is two columns wide, and on a desktop two rows tall.
    expect(cell('Weather')).toHaveClass('col-span-2', 'lg:row-span-2');
    expect(cell('Net worth')).toHaveClass('lg:col-start-3');
    expect(within(cell('Weather')).getByText('Clear sky')).toBeInTheDocument();
    // Greeting 10, quote 15, net worth 20, clock 22, weather 24, today 30; the rest keep to their own titles.
    expect(
      screen
        .getAllByRole('region')
        .slice(0, 6)
        .map((region) => within(region).getAllByRole('heading')[0]!.textContent),
    ).toEqual(['Greeting', 'Quote of the day', 'Net worth', 'Clock', 'Weather', 'Today']);
    expect(screen.getAllByRole('region')).toHaveLength(tileSpecs(webModules).length);
  });

  it('holds a place for the panel while Home loads', () => {
    const home = deferred();
    mockApi({ [URL_USD]: () => home.promise });
    const { container } = renderHome(webModules);

    const panels = [...container.querySelectorAll('[data-tile-placeholder]')].filter((cell) =>
      cell.classList.contains('h-56'),
    );
    expect(panels).toHaveLength(1);
    expect(panels[0]).toHaveClass('col-span-2', 'lg:row-span-2', 'lg:h-auto');
  });

  it('keeps every other tile when the weather failed or has not arrived yet', async () => {
    mockApi({
      [URL_USD]: jsonResponse(200, realView({ [WEATHER_TILES.now]: { ok: false, error: 'failed' } })),
    });
    renderHome(webModules);

    expect(within(await tile('Weather')).getByText('Couldn’t load this tile.')).toBeInTheDocument();
    expect(within(await tile('Clock')).getByText('December 8')).toBeInTheDocument();
    expect(await tile('Net worth')).toBeInTheDocument();
  });

  it('keeps every other tile when the clock’s zone is one the browser does not know', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockApi({
      [URL_USD]: jsonResponse(200, realView({ [HOME_TILES.clock]: { ok: true, data: { timeZone: 'Mars/Olympus' } } })),
    });
    renderHome(webModules);

    expect(within(await tile('Clock')).getByText('Couldn’t load this tile.')).toBeInTheDocument();
    expect(within(await tile('Weather')).getByText('Clear sky')).toBeInTheDocument();
  });
});
