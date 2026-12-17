import type { Locale } from '@magnetary/shared';
import { PAGE_TITLE_CLASS, SEGMENTED_CLASS, segmentClass } from '../../components/formControls';
import { BackLink } from '../../components/parts';
import { useLocale, useT } from '../../lib/i18n';
import { useSaveSettings } from '../../lib/me';
import { useThemePreference, type ThemePreference } from '../../lib/theme';
import { messages } from './messages';

/** Each language is named in itself, whatever language the page is in. */
const LANGUAGES: { value: Locale; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'az', label: 'Azərbaycanca' },
];

/** The color theme (follow the device, or always light or dark) and the language of the app. */
export function AppearancePage() {
  const t = useT(messages);
  const [preference, setPreference] = useThemePreference();
  const locale = useLocale();
  const save = useSaveSettings();
  const themes: { value: ThemePreference; label: string }[] = [
    { value: 'system', label: t.themeSystem },
    { value: 'light', label: t.themeLight },
    { value: 'dark', label: t.themeDark },
  ];

  return (
    <div className="flex flex-col gap-3">
      <BackLink to="/settings">{t.settings}</BackLink>
      <h1 className={`px-1 ${PAGE_TITLE_CLASS}`}>{t.appearance}</h1>
      <p className="px-1 text-base text-ink/72">{t.systemFollows}</p>
      <div role="group" aria-label={t.colorTheme} className={`self-start ${SEGMENTED_CLASS}`}>
        {themes.map((choice) => (
          <button
            key={choice.value}
            type="button"
            aria-pressed={preference === choice.value}
            onClick={() => setPreference(choice.value)}
            className={segmentClass(preference === choice.value)}
          >
            {choice.label}
          </button>
        ))}
      </div>
      <h2 className="mt-3 px-1 text-lg font-semibold text-ink">{t.language}</h2>
      <p className="px-1 text-base text-ink/72">{t.languageHint}</p>
      <div role="group" aria-label={t.language} className={`self-start ${SEGMENTED_CLASS}`}>
        {LANGUAGES.map((choice) => (
          <button
            key={choice.value}
            type="button"
            lang={choice.value}
            aria-pressed={locale === choice.value}
            // The session redraws in the new language once it is chosen; a refused save puts the old one back.
            onClick={() => void save({ locale: choice.value }).catch(() => undefined)}
            className={segmentClass(locale === choice.value)}
          >
            {choice.label}
          </button>
        ))}
      </div>
    </div>
  );
}
