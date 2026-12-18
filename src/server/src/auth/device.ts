// The desktop app's WebKit user agent ends in "Magnetary/<version>", so it comes before Safari.
const BROWSERS: readonly [RegExp, string][] = [
  [/Magnetary\//, 'Magnetary'],
  [/Edg(?:e|A|iOS)?\//, 'Edge'],
  [/OPR\/|Opera/, 'Opera'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];

// iPhone and iPad come before macOS, whose "like Mac OS X" they also carry; Android before Linux.
const SYSTEMS: readonly [RegExp, string][] = [
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/Macintosh|Mac OS X/, 'macOS'],
  [/CrOS/, 'ChromeOS'],
  [/Linux/, 'Linux'],
];

const first = (patterns: readonly [RegExp, string][], text: string) =>
  patterns.find(([pattern]) => pattern.test(text))?.[1];

/** The browser and the system a user agent names, each null when it names none. */
export function deviceParts(userAgent: string | null): { browser: string | null; system: string | null } {
  if (!userAgent) return { browser: null, system: null };
  return { browser: first(BROWSERS, userAgent) ?? null, system: first(SYSTEMS, userAgent) ?? null };
}

/** A short name for a signed-in browser from its user agent: "Chrome on macOS", "Safari on iPhone". */
export function deviceLabel(userAgent: string | null): string {
  const { browser, system } = deviceParts(userAgent);
  if (browser && system) return `${browser} on ${system}`;
  return browser ?? system ?? 'Unknown device';
}
