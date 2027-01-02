import { WEATHER_TILES, type WeatherSummary, type WeatherTile } from '@magnetary/shared';
import { TileFrame } from '../../../components/Tile';
import { textOf, useT } from '../../../lib/i18n';
import { defineTile, type TileProps } from '../../types';
import { clock24, degrees, weekdayOf } from '../format';
import { messages } from '../messages';
import { WeatherIcon } from '../WeatherIcon';

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-semibold text-ink/72">{label}</dt>
      <dd className="num num-public text-sm font-bold">{value}</dd>
    </div>
  );
}

function Report({ weather, today }: { weather: WeatherSummary; today: string }) {
  const t = useT(messages);
  return (
    <div className="flex flex-1 flex-col justify-between gap-4 pt-1">
      <div className="flex items-center gap-3">
        <WeatherIcon kind={weather.kind} isDay={weather.isDay} className="size-16 shrink-0" />
        <div className="min-w-0">
          <p className="num num-public text-[44px] leading-none font-extrabold">
            {degrees(weather.temperature)}
            <span className="text-2xl">C</span>
          </p>
          <p className="mt-1 text-base font-bold">{t.condition(weather.label)}</p>
        </div>
      </div>

      <p className="num num-public text-sm text-ink/72">
        {t.summary(degrees(weather.feelsLike), degrees(weather.high), degrees(weather.low))}
      </p>

      <dl className="flex flex-wrap gap-x-5 gap-y-2">
        <Fact label={t.wind} value={t.windSpeed(weather.windKmh)} />
        <Fact label={t.humidity} value={`${weather.humidity}%`} />
        {weather.rainChance !== null && <Fact label={t.chanceOfRain} value={`${weather.rainChance}%`} />}
        <Fact label={t.sunrise} value={clock24(weather.sunrise)} />
        <Fact label={t.sunset} value={clock24(weather.sunset)} />
      </dl>

      {weather.days.length > 0 && (
        <ul className="@container grid grid-flow-col auto-cols-fr gap-1 sm:gap-2">
          {weather.days.map((day) => (
            <li key={day.date} className="flex flex-col items-center gap-0.5 rounded-2xl bg-mist py-2">
              <span className="text-xs font-semibold whitespace-nowrap text-ink/72">
                {day.date === today ? t.today : weekdayOf(day.date)}
              </span>
              <WeatherIcon kind={day.kind} isDay className="size-8" />
              <span className="sr-only">{t.condition(day.label)}</span>
              <span className="num num-public flex flex-col items-center text-sm font-bold @lg:flex-row @lg:gap-1">
                {degrees(day.high)} <span className="font-semibold text-ink/72">{degrees(day.low)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}

      {weather.stale && (
        <p className="num num-public text-xs text-ink/72">{t.updated(Math.floor(weather.ageMinutes / 60))}</p>
      )}
    </div>
  );
}

/** The weather now and each day of the week ahead, today first, from the stored forecast. It opens no page. */
function WeatherTileView({ data: { weather }, today }: TileProps<WeatherTile>) {
  const t = useT(messages);
  return (
    <TileFrame title={t.title} tone="white" aside={weather?.place} className="flex flex-col">
      {weather ? <Report weather={weather} today={today} /> : <p className="mt-2 text-sm text-ink/72">{t.onItsWay}</p>}
    </TileFrame>
  );
}

export const weatherTile = defineTile<WeatherTile>({
  id: WEATHER_TILES.now,
  get title() {
    return textOf({ en: 'Weather', az: 'Hava' });
  },
  order: 24,
  size: 'panel',
  Component: WeatherTileView,
});
