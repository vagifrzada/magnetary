import { PAGE_TITLE_CLASS, SEGMENTED_CLASS, segmentClass } from '../../components/formControls';
import { BackLink } from '../../components/parts';
import { useThemePreference, type ThemePreference } from '../../lib/theme';

const CHOICES: { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

/** The color theme: follow the device, or always light or dark. */
export function AppearancePage() {
  const [preference, setPreference] = useThemePreference();

  return (
    <div className="flex flex-col gap-3">
      <BackLink to="/settings">Settings</BackLink>
      <h1 className={`px-1 ${PAGE_TITLE_CLASS}`}>Appearance</h1>
      <p className="px-1 text-base text-ink/72">System follows your device’s light or dark setting.</p>
      <div role="group" aria-label="Color theme" className={`self-start ${SEGMENTED_CLASS}`}>
        {CHOICES.map((choice) => (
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
    </div>
  );
}
