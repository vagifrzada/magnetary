import { readFileSync } from 'node:fs';
import type { WeatherSummary } from '@magnetary/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fixedClock, type FixedClock } from '../src/clock';
import { weatherReports } from '../src/db/schema';
import { moduleDepsOf } from '../src/modules/runtime';
import { weatherConfig } from '../src/modules/weather/config';
import { weatherModule, weatherNowTile } from '../src/modules/weather';
import { fetchForecast, type WeatherReport } from '../src/modules/weather/openMeteo';
import { resetDb, testDeps } from './helpers';

const forecast = readFileSync(new URL('./fixtures/open-meteo/baku-forecast.json', import.meta.url), 'utf8');
const forecastJson = () => JSON.parse(forecast) as Record<string, any>;

const BAKU = weatherConfig({});
const BAKU_KEY = '40.4093,49.8671';
const HOUR = 60 * 60 * 1000;

const fakeFetch = (body: unknown = forecast, init?: ResponseInit) =>
  vi.fn<typeof fetch>(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), init));

/** What the fixture reduces to. */
const BAKU_REPORT: WeatherReport = {
  current: { temperature: 11.4, feelsLike: 8.6, code: 2, isDay: true, windKmh: 23.7, humidity: 71 },
  days: [
    { date: '2026-12-08', code: 2, high: 12.3, low: 6.2, rainChance: 10, sunrise: '07:21', sunset: '17:12' },
    { date: '2026-12-09', code: 61, high: 10.8, low: 7.4, rainChance: 65, sunrise: '07:22', sunset: '17:12' },
    { date: '2026-12-10', code: 3, high: 9.5, low: 5.9, rainChance: null, sunrise: '07:23', sunset: '17:12' },
    { date: '2026-12-11', code: 0, high: 11.1, low: 4.4, rainChance: 0, sunrise: '07:24', sunset: '17:13' },
  ],
};

describe('weatherConfig', () => {
  it('defaults to Baku in the app’s time zone when nothing is set', () => {
    expect(weatherConfig({})).toEqual({
      latitude: 40.4093,
      longitude: 49.8671,
      place: 'Baku',
      timeZone: 'Asia/Baku',
      placeKey: BAKU_KEY,
    });
  });

  it('defaults every value that is an empty string or only spaces', () => {
    const env = { WEATHER_LATITUDE: '', WEATHER_LONGITUDE: '  ', WEATHER_PLACE: ' ', APP_TZ: '' };
    expect(weatherConfig(env)).toEqual(weatherConfig({}));
  });

  it('uses the values it is given, and files the forecast under their coordinates', () => {
    const config = weatherConfig({
      WEATHER_LATITUDE: '41.7151',
      WEATHER_LONGITUDE: ' 44.8271 ',
      WEATHER_PLACE: ' Tbilisi ',
      APP_TZ: 'Asia/Tbilisi',
    });
    expect(config).toEqual({
      latitude: 41.7151,
      longitude: 44.8271,
      place: 'Tbilisi',
      timeZone: 'Asia/Tbilisi',
      placeKey: '41.7151,44.8271',
    });
  });

  it('accepts negative coordinates and the limits themselves', () => {
    expect(weatherConfig({ WEATHER_LATITUDE: '-90', WEATHER_LONGITUDE: '180' })).toMatchObject({
      latitude: -90,
      longitude: 180,
    });
  });

  it.each([
    ['a latitude over 90', { WEATHER_LATITUDE: '91' }, 'WEATHER_LATITUDE must be a number from -90 to 90.'],
    ['a latitude under -90', { WEATHER_LATITUDE: '-90.5' }, 'WEATHER_LATITUDE must be a number from -90 to 90.'],
    ['a longitude over 180', { WEATHER_LONGITUDE: '181' }, 'WEATHER_LONGITUDE must be a number from -180 to 180.'],
    ['a latitude that is not a number', { WEATHER_LATITUDE: 'north' }, 'WEATHER_LATITUDE must be a number'],
    ['an infinite longitude', { WEATHER_LONGITUDE: 'Infinity' }, 'WEATHER_LONGITUDE must be a number'],
  ])('throws on %s', (_name, env, message) => {
    expect(() => weatherConfig(env)).toThrow(message);
  });
});

describe('fetchForecast', () => {
  it('reduces a realistic Open-Meteo reply to what the tile reads', async () => {
    expect(await fetchForecast(fakeFetch(), BAKU)).toEqual(BAKU_REPORT);
  });

  it('asks for the place, the fields and four days in the app’s zone, through the fetch it was given', async () => {
    const fetchImpl = fakeFetch();
    await fetchForecast(fetchImpl, BAKU);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const url = new URL(String(fetchImpl.mock.calls[0]![0]));
    expect(url.origin + url.pathname).toBe('https://api.open-meteo.com/v1/forecast');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      latitude: '40.4093',
      longitude: '49.8671',
      current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m,is_day',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset',
      temperature_unit: 'celsius',
      wind_speed_unit: 'kmh',
      timezone: 'Asia/Baku',
      forecast_days: '4',
    });
    expect(fetchImpl.mock.calls[0]![1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('reads is_day 0 as night', async () => {
    const body = forecastJson();
    body.current.is_day = 0;
    expect((await fetchForecast(fakeFetch(body), BAKU)).current.isDay).toBe(false);
  });

  it('rejects a status that is not OK', async () => {
    await expect(fetchForecast(fakeFetch(forecast, { status: 503 }), BAKU)).rejects.toThrow('HTTP 503');
  });

  it.each<[string, (body: Record<string, any>) => void]>([
    ['no current block', (body) => delete body.current],
    ['a temperature out of range', (body) => (body.current.temperature_2m = 300)],
    ['a humidity over 100', (body) => (body.current.relative_humidity_2m = 140)],
    ['an is_day that is not 0 or 1', (body) => (body.current.is_day = 2)],
    ['three days instead of four', (body) => body.daily.time.pop()],
    ['arrays of different lengths', (body) => body.daily.weather_code.pop()],
    ['a sunrise that is not a local time', (body) => (body.daily.sunrise[0] = '07:21')],
    ['a date that is not a date', (body) => (body.daily.time[1] = 'tomorrow')],
    ['a rain chance over 100', (body) => (body.daily.precipitation_probability_max[0] = 101)],
  ])('rejects a reply with %s', async (_name, break_) => {
    const body = forecastJson();
    break_(body);
    await expect(fetchForecast(fakeFetch(body), BAKU)).rejects.toThrow('unexpected reply');
  });

  it('rejects an error object in the place of a forecast', async () => {
    const error = { error: true, reason: 'Latitude must be in range of -90 to 90°. Given: 400.0.' };
    await expect(fetchForecast(fakeFetch(error), BAKU)).rejects.toThrow('unexpected reply');
  });
});

describe('the forecast refresh job', () => {
  const job = weatherModule.jobs![0]!;

  async function depsAt(clock: FixedClock, fetchImpl: typeof fetch, env: Record<string, string> = {}) {
    return moduleDepsOf(await testDeps({ clock, fetchImpl, env }), [weatherModule]);
  }

  beforeEach(async () => {
    await resetDb((await testDeps()).db);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('runs every 30 minutes and once at start, and both do the same refresh', () => {
    expect(job.cron).toBe('*/30 * * * *');
    expect(job.atStart).toBe(job.run);
  });

  it('stores the reduced forecast under the place key with the time it was fetched', async () => {
    const clock = fixedClock('2026-12-08');
    const deps = await depsAt(clock, fakeFetch());
    await job.run(deps);
    expect(await deps.db.select().from(weatherReports)).toEqual([
      { placeKey: BAKU_KEY, report: BAKU_REPORT, fetchedAt: clock.now() },
    ]);
  });

  it('keeps one row per place and replaces a place’s row when it refreshes again', async () => {
    const clock = fixedClock('2026-12-08');
    const deps = await depsAt(clock, fakeFetch());
    await job.run(deps);
    const body = forecastJson();
    body.current.temperature_2m = 3.5;
    clock.advance(HOUR);
    await job.run(await depsAt(clock, fakeFetch(body)));
    await job.run(await depsAt(clock, fakeFetch(), { WEATHER_LATITUDE: '41.7151', WEATHER_LONGITUDE: '44.8271' }));

    const rows = await deps.db.select().from(weatherReports);
    expect(rows.map((row) => row.placeKey).sort()).toEqual(['40.4093,49.8671', '41.7151,44.8271']);
    const baku = rows.find((row) => row.placeKey === BAKU_KEY)!;
    expect(baku.report.current.temperature).toBe(3.5);
    expect(baku.fetchedAt).toEqual(clock.now());
  });

  it('leaves the last good forecast in place when a refresh fails', async () => {
    const clock = fixedClock('2026-12-08');
    const deps = await depsAt(clock, fakeFetch());
    await job.run(deps);
    clock.advance(HOUR);
    await expect(job.run(await depsAt(clock, fakeFetch('{}', { status: 500 })))).rejects.toThrow('HTTP 500');
    await expect(job.run(await depsAt(clock, fakeFetch({ current: {} })))).rejects.toThrow('unexpected reply');
    const [row] = await deps.db.select().from(weatherReports);
    expect(row).toMatchObject({ report: BAKU_REPORT });
    expect(row!.fetchedAt.getTime()).toBe(clock.now().getTime() - HOUR);
  });
});

describe('the weather tile', () => {
  const TODAY = '2026-12-08';
  let clock: FixedClock;

  beforeEach(async () => {
    await resetDb((await testDeps()).db);
    clock = fixedClock(TODAY);
  });

  /** Stores `report` for Baku, fetched `ageMs` before now. */
  async function store(report: WeatherReport = BAKU_REPORT, ageMs = 0, placeKey = BAKU_KEY) {
    const { db } = await testDeps();
    await db.insert(weatherReports).values({ placeKey, report, fetchedAt: new Date(clock.now().getTime() - ageMs) });
  }

  /** The tile's answer; it fails the test if the tile reaches for the network. */
  async function load(env: Record<string, string> = {}) {
    const fetchImpl = vi.fn<typeof fetch>();
    const deps = moduleDepsOf(await testDeps({ clock, fetchImpl, env }), [weatherModule]);
    const data = await weatherNowTile.load(deps, { today: TODAY, currency: 'USD' });
    expect(fetchImpl).not.toHaveBeenCalled();
    return data;
  }

  it('answers none while nothing is stored', async () => {
    expect(await load()).toEqual({ weather: null });
  });

  it('shapes today and the next three days from the stored forecast, in whole numbers', async () => {
    await store(BAKU_REPORT, 25 * 60_000 + 30_000);
    const expected: WeatherSummary = {
      place: 'Baku',
      temperature: 11,
      feelsLike: 9,
      kind: 'partly-cloudy',
      label: 'Partly cloudy',
      isDay: true,
      windKmh: 24,
      humidity: 71,
      high: 12,
      low: 6,
      rainChance: 10,
      sunrise: '07:21',
      sunset: '17:12',
      days: [
        { date: '2026-12-09', kind: 'rain', label: 'Light rain', high: 11, low: 7 },
        { date: '2026-12-10', kind: 'cloudy', label: 'Overcast', high: 10, low: 6 },
        { date: '2026-12-11', kind: 'clear', label: 'Clear sky', high: 11, low: 4 },
      ],
      stale: false,
      ageMinutes: 25,
    };
    expect(await load()).toEqual({ weather: expected });
  });

  it('keeps a missing rain chance as null', async () => {
    const [, , noRainFigure, clear] = BAKU_REPORT.days;
    await store({
      ...BAKU_REPORT,
      days: [
        { ...noRainFigure!, date: TODAY },
        { ...clear!, date: '2026-12-09' },
      ],
    });
    expect((await load()).weather).toMatchObject({ rainChance: null, days: [{ date: '2026-12-09' }] });
  });

  it('starts at today when the stored forecast began on an earlier day', async () => {
    const earlier: WeatherReport = {
      ...BAKU_REPORT,
      days: [{ ...BAKU_REPORT.days[0]!, date: '2026-12-07', high: 20, low: 15 }, ...BAKU_REPORT.days],
    };
    await store(earlier);
    const { weather } = await load();
    expect(weather).toMatchObject({ high: 12, low: 6 });
    expect(weather!.days.map((day) => day.date)).toEqual(['2026-12-09', '2026-12-10', '2026-12-11']);
  });

  it('answers none when the stored forecast no longer reaches today', async () => {
    const old: WeatherReport = {
      ...BAKU_REPORT,
      days: BAKU_REPORT.days.map((day, i) => ({ ...day, date: `2026-12-0${i + 3}` })),
    };
    await store(old);
    expect(await load()).toEqual({ weather: null });
  });

  it('is fresh at exactly 3 hours and stale after', async () => {
    await store(BAKU_REPORT, 3 * HOUR);
    expect((await load()).weather).toMatchObject({ stale: false, ageMinutes: 180 });
    await resetDb((await testDeps()).db);
    await store(BAKU_REPORT, 3 * HOUR + 60_000);
    expect((await load()).weather).toMatchObject({ stale: true, ageMinutes: 181 });
  });

  it('never shows a negative age when the stored time is ahead of the clock', async () => {
    await store(BAKU_REPORT, -HOUR);
    expect((await load()).weather).toMatchObject({ stale: false, ageMinutes: 0 });
  });

  it('reads only the configured place, under the name the config gives', async () => {
    await store(BAKU_REPORT, 0, '41.7151,44.8271');
    expect(await load()).toEqual({ weather: null });
    const env = { WEATHER_LATITUDE: '41.7151', WEATHER_LONGITUDE: '44.8271', WEATHER_PLACE: 'Tbilisi' };
    expect((await load(env)).weather).toMatchObject({ place: 'Tbilisi', temperature: 11 });
  });

  it('draws an unknown weather code as cloud', async () => {
    await store({ ...BAKU_REPORT, current: { ...BAKU_REPORT.current, code: 1234 } });
    expect((await load()).weather).toMatchObject({ kind: 'cloudy', label: 'Cloudy' });
  });
});
