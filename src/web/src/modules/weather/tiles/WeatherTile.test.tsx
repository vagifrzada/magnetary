import { WEATHER_TILES, type WeatherSummary } from '@magnetary/shared';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { LocaleProvider } from '../../../lib/i18n';
import { weatherTile } from './WeatherTile';

const WEATHER: WeatherSummary = {
  place: 'Baku',
  temperature: 7,
  feelsLike: 5,
  kind: 'partly-cloudy',
  label: 'Partly cloudy',
  isDay: true,
  windKmh: 18,
  humidity: 64,
  high: 9,
  low: -2,
  rainChance: 30,
  sunrise: '7:23',
  sunset: '17:12',
  days: [
    { date: '2026-12-14', kind: 'partly-cloudy', label: 'Partly cloudy', high: 9, low: -2 },
    { date: '2026-12-15', kind: 'rain', label: 'Rain', high: 8, low: 3 },
    { date: '2026-12-16', kind: 'snow', label: 'Snow', high: 1, low: -4 },
    { date: '2026-12-17', kind: 'clear', label: 'Clear sky', high: 11, low: 4 },
  ],
  stale: false,
  ageMinutes: 20,
};

function renderTile(weather: WeatherSummary | null) {
  const { Component } = weatherTile;
  return render(
    <MemoryRouter>
      <Component data={{ weather }} currency="USD" today="2026-12-14" />
    </MemoryRouter>,
  );
}

const tile = () => screen.getByRole('region', { name: 'Weather' });

describe('WeatherTile', () => {
  it('is the Weather panel on Home', () => {
    expect(weatherTile).toMatchObject({ id: WEATHER_TILES.now, title: 'Weather', order: 24, size: 'panel' });
  });

  it('shows the place, the temperature, the condition and feels like, high and low', () => {
    renderTile(WEATHER);

    expect(within(tile()).getByText('Baku')).toBeInTheDocument();
    expect(within(tile()).getByText('7°', { exact: false })).toHaveTextContent('7°C');
    expect(within(tile()).getAllByText('Partly cloudy')[0]).toBeInTheDocument();
    expect(within(tile()).getByText('Feels like 5° · High 9° · Low −2°')).toBeInTheDocument();
  });

  it('shows wind, humidity and the chance of rain, and leaves the rain out when the forecast has none', () => {
    const { unmount } = renderTile(WEATHER);
    const facts = within(tile());
    expect(facts.getByText('18 km/h')).toBeInTheDocument();
    expect(facts.getByText('64%')).toBeInTheDocument();
    expect(facts.getByText('Chance of rain')).toBeInTheDocument();
    expect(facts.getByText('30%')).toBeInTheDocument();
    unmount();

    renderTile({ ...WEATHER, rainChance: null });
    expect(within(tile()).queryByText('Chance of rain')).not.toBeInTheDocument();
  });

  it('writes sunrise and sunset in 24 hours', () => {
    renderTile(WEATHER);

    expect(within(tile()).getByText('Sunrise').nextElementSibling).toHaveTextContent('07:23');
    expect(within(tile()).getByText('Sunset').nextElementSibling).toHaveTextContent('17:12');
    expect(tile()).not.toHaveTextContent(/AM|PM/);
  });

  it('lists today and the days after it with their weekday, condition and high and low', () => {
    renderTile(WEATHER);

    const days = within(within(tile()).getByRole('list')).getAllByRole('listitem');
    expect(days.map((day) => day.textContent)).toEqual([
      'TodayPartly cloudy9° −2°',
      'TueRain8° 3°',
      'WedSnow1° −4°',
      'ThuClear sky11° 4°',
    ]);
  });

  it('draws no list of days when the forecast has none', () => {
    renderTile({ ...WEATHER, days: [] });

    expect(within(tile()).queryByRole('list')).not.toBeInTheDocument();
  });

  it('says when the numbers are out of date, in whole hours, and only then', () => {
    const { unmount } = renderTile(WEATHER);
    expect(within(tile()).queryByText(/Updated/)).not.toBeInTheDocument();
    unmount();

    renderTile({ ...WEATHER, stale: true, ageMinutes: 250 });
    expect(within(tile()).getByText('Updated 4 h ago')).toBeInTheDocument();
  });

  it('says the weather is on its way before the first forecast has arrived', () => {
    renderTile(null);

    expect(within(tile()).getByText('Weather is on its way.')).toBeInTheDocument();
    expect(within(tile()).queryByRole('list')).not.toBeInTheDocument();
  });

  it('keeps its figures readable in privacy mode', () => {
    renderTile(WEATHER);

    expect(within(tile()).getByText('64%')).toHaveClass('num-public');
    expect(within(tile()).getByText('Feels like 5° · High 9° · Low −2°')).toHaveClass('num-public');
  });
});

describe('WeatherTile in Azerbaijani', () => {
  it('names the conditions, the facts and the next days in Azerbaijani', () => {
    const { Component } = weatherTile;
    render(
      <LocaleProvider locale="az">
        <MemoryRouter>
          <Component data={{ weather: WEATHER }} currency="USD" today="2026-12-14" />
        </MemoryRouter>
      </LocaleProvider>,
    );
    const panel = within(screen.getByRole('region', { name: 'Hava' }));

    expect(panel.getAllByText('Qismən buludlu')[0]).toBeInTheDocument();
    expect(panel.getByText('Hiss olunan 5° · Ən yüksək 9° · Ən aşağı −2°')).toBeInTheDocument();
    expect(panel.getByText('18 km/saat')).toBeInTheDocument();
    expect(panel.getByText('Yağış ehtimalı')).toBeInTheDocument();
    expect(panel.getByText('Bu gün')).toBeInTheDocument();
    expect(panel.getByText('Ç.A.')).toBeInTheDocument();
    expect(panel.getByText('Yağış')).toBeInTheDocument();
  });
});
