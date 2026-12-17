import type { PlaceOption, WeatherPlace } from '@magnetary/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Field, PAGE_TITLE_CLASS, TextInput, TILE_PILL_CLASS } from '../../components/formControls';
import { BackLink } from '../../components/parts';
import { useToast } from '../../components/Toast';
import { useT } from '../../lib/i18n';
import { useLocate, useSaveSettings, useSettings } from '../../lib/me';
import { useDebounced } from '../../lib/useDebounced';
import { usePlaces } from './accountHooks';
import { messages } from './messages';

const CARD = 'flex max-w-xl flex-col gap-3 rounded-[26px] bg-white p-3.5';
const OPTION =
  'flex min-h-11 w-full items-center justify-between gap-3 rounded-[14px] px-3 text-left text-base text-ink outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal';
const PLACE_SEARCH_MIN = 2;

/** Where you are, found for you: the device’s time zone and the city of your connection, which you can override. */
export function RegionPage() {
  const t = useT(messages);
  return (
    <div className="flex flex-col gap-3">
      <BackLink to="/settings">{t.settings}</BackLink>
      <h1 className={`px-1 ${PAGE_TITLE_CLASS}`}>{t.region}</h1>
      <TimeZoneCard />
      <WeatherCard />
    </div>
  );
}

function CheckIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 shrink-0 text-teal">
      <path
        d="m4.5 10.5 3.5 3.5 7.5-8"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.25}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** One choice in a list: a button that says whether it is the chosen one. */
function Choice({ chosen, onPick, children }: { chosen: boolean; onPick: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={onPick}
      className={`${OPTION} ${chosen ? 'bg-mist font-semibold' : ''}`}
    >
      <span className="min-w-0 truncate">{children}</span>
      {chosen && <CheckIcon />}
    </button>
  );
}

function TimeZoneCard() {
  const t = useT(messages);
  const { timeZone } = useSettings();
  return (
    <section aria-labelledby="zone-title" className={CARD}>
      <h2 id="zone-title" className="text-lg font-semibold text-ink">
        {t.timeZone}
      </h2>
      <p className="text-2xl font-extrabold text-ink">{timeZone}</p>
      <p className="text-sm text-ink/72">{t.timeZoneHint}</p>
    </section>
  );
}

const samePlace = (a: WeatherPlace | null, b: PlaceOption) =>
  a !== null && a.name === b.name && a.latitude === b.latitude && a.longitude === b.longitude;

function WeatherCard() {
  const t = useT(messages);
  const { settings, defaults } = useSettings();
  const save = useSaveSettings();
  const locate = useLocate();
  const toast = useToast();
  const client = useQueryClient();
  const [choosing, setChoosing] = useState(false);
  const [query, setQuery] = useState('');
  const search = useDebounced(query.trim(), 300);
  const places = usePlaces(search);
  const searching = search.length >= PLACE_SEARCH_MIN;
  const auto = settings.weatherAuto;

  function pick(place: WeatherPlace) {
    save({ weather: place, weatherAuto: false }).then(
      () => {
        toast(t.citySaved);
        setChoosing(false);
        setQuery('');
        void client.invalidateQueries({ queryKey: ['home'] });
      },
      () => toast(t.citySaveFailed, 'error'),
    );
  }

  function followLocation() {
    save({ weatherAuto: true })
      .then(() => locate())
      .then(
        () => {
          toast(t.cityFromLocation);
          setChoosing(false);
          void client.invalidateQueries({ queryKey: ['home'] });
        },
        () => toast(t.locationFailed, 'error'),
      );
  }

  return (
    <section aria-labelledby="weather-title" className={CARD}>
      <h2 id="weather-title" className="text-lg font-semibold text-ink">
        {t.weather}
      </h2>
      <p className="text-2xl font-extrabold text-ink">{settings.weather?.name ?? defaults.weatherPlace}</p>
      <p className="text-sm text-ink/72">{auto ? t.weatherFound : t.weatherChosen}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setChoosing(true)} className={TILE_PILL_CLASS}>
          {auto ? t.chooseCity : t.changeCity}
        </button>
        {!auto && (
          <button type="button" onClick={followLocation} className={TILE_PILL_CLASS}>
            {t.useLocation}
          </button>
        )}
      </div>
      {choosing && (
        <>
          <Field label={t.searchCities} hint={t.atLeast2}>
            {(control) => (
              <TextInput
                {...control}
                type="search"
                autoComplete="off"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            )}
          </Field>
          {searching &&
            (places.isError ? (
              <p role="alert" className="text-sm text-pomegranate">
                {t.searchFailed}
              </p>
            ) : places.data === undefined || places.isFetching ? (
              <p role="status" className="text-sm text-ink/72">
                {t.searching}
              </p>
            ) : places.data.places.length === 0 ? (
              <p className="text-sm text-ink/72">{t.noCity(search)}</p>
            ) : (
              <ul aria-label={t.cities} className="flex flex-col">
                {places.data.places.map((place) => (
                  <li key={`${place.name}|${place.latitude}|${place.longitude}`}>
                    <Choice
                      chosen={!auto && samePlace(settings.weather, place)}
                      onPick={() =>
                        pick({
                          name: place.name,
                          latitude: place.latitude,
                          longitude: place.longitude,
                          timeZone: place.timeZone,
                        })
                      }
                    >
                      {place.label}
                    </Choice>
                  </li>
                ))}
              </ul>
            ))}
        </>
      )}
    </section>
  );
}
