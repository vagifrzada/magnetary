import { WEATHER_TILES, type WeatherSummary, type WeatherTile } from '@magnetary/shared';
import { TileFrame } from '../../../components/Tile';
import { defineTile, type TileProps } from '../../types';
import { clock24, degrees, weekdayOf } from '../format';
import { WeatherIcon } from '../WeatherIcon';

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-semibold text-ink/72">{label}</dt>
      <dd className="num num-public text-sm font-bold">{value}</dd>
    </div>
  );
}

function Report({ weather }: { weather: WeatherSummary }) {
  return (
    <div className="flex flex-1 flex-col justify-between gap-4 pt-1">
      <div className="flex items-center gap-3">
        <WeatherIcon kind={weather.kind} isDay={weather.isDay} className="size-16 shrink-0" />
        <div className="min-w-0">
          <p className="num num-public text-[44px] leading-none font-extrabold">
            {degrees(weather.temperature)}
            <span className="text-2xl">C</span>
          </p>
          <p className="mt-1 text-base font-bold">{weather.label}</p>
        </div>
      </div>

      <p className="num num-public text-sm text-ink/72">
        Feels like {degrees(weather.feelsLike)} · High {degrees(weather.high)} · Low {degrees(weather.low)}
      </p>

      <dl className="flex flex-wrap gap-x-5 gap-y-2">
        <Fact label="Wind" value={`${weather.windKmh} km/h`} />
        <Fact label="Humidity" value={`${weather.humidity}%`} />
        {weather.rainChance !== null && <Fact label="Chance of rain" value={`${weather.rainChance}%`} />}
        <Fact label="Sunrise" value={clock24(weather.sunrise)} />
        <Fact label="Sunset" value={clock24(weather.sunset)} />
      </dl>

      {weather.days.length > 0 && (
        <ul className="grid grid-cols-3 gap-2">
          {weather.days.map((day) => (
            <li key={day.date} className="flex flex-col items-center gap-0.5 rounded-2xl bg-mist px-1 py-2">
              <span className="text-xs font-semibold text-ink/72">{weekdayOf(day.date)}</span>
              <WeatherIcon kind={day.kind} isDay className="size-8" />
              <span className="sr-only">{day.label}</span>
              <span className="num num-public text-sm font-bold">
                {degrees(day.high)} <span className="font-semibold text-ink/72">{degrees(day.low)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}

      {weather.stale && (
        <p className="num num-public text-xs text-ink/72">Updated {Math.floor(weather.ageMinutes / 60)} h ago</p>
      )}
    </div>
  );
}

/** The weather now and the next three days, from the stored forecast. It opens no page. */
function WeatherTileView({ data: { weather } }: TileProps<WeatherTile>) {
  return (
    <TileFrame title="Weather" tone="white" aside={weather?.place} className="flex flex-col">
      {weather ? <Report weather={weather} /> : <p className="mt-2 text-sm text-ink/72">Weather is on its way.</p>}
    </TileFrame>
  );
}

export const weatherTile = defineTile<WeatherTile>({
  id: WEATHER_TILES.now,
  title: 'Weather',
  order: 24,
  size: 'panel',
  Component: WeatherTileView,
});
