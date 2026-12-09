import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../src', import.meta.url));
const THEME = join(SRC, 'styles/theme.css');
const AA_BODY = 4.5;

type Rgb = [number, number, number];

/** The palette as the app uses it: every `--color-<name>: #rrggbb;` in the theme. */
function readPalette(): Record<string, Rgb> {
  const palette: Record<string, Rgb> = { white: [255, 255, 255] };
  for (const [, name, hex] of readFileSync(THEME, 'utf8').matchAll(
    /--color-([a-z]+):\s*#([0-9a-f]{6})\b/gi,
  )) {
    palette[name!] = [0, 2, 4].map((at) => parseInt(hex!.slice(at, at + 2), 16)) as Rgb;
  }
  return palette;
}

/** WCAG 2 relative luminance. */
function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(text: Rgb, background: Rgb): number {
  const [light, dark] = [luminance(text), luminance(background)].sort((a, b) => b - a);
  return (light! + 0.05) / (dark! + 0.05);
}

/** `text` laid over `background` at the given opacity, as the browser paints `text-ink/65`. */
function over(text: Rgb, background: Rgb, opacity: number): Rgb {
  return text.map((channel, i) => channel * opacity + background[i]! * (1 - opacity)) as Rgb;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : [path];
  });
}

const palette = readPalette();
const color = (name: string): Rgb => {
  const rgb = palette[name];
  if (rgb === undefined) throw new Error(`${THEME} has no --color-${name}`);
  return rgb;
};

const pairs: [string, Rgb, Rgb][] = [
  ['ink on sea glass', color('ink'), color('seaglass')],
  ['ink on surface', color('ink'), color('surface')],
  ['white on caspian', color('white'), color('caspian')],
  ['pomegranate on surface', color('pomegranate'), color('surface')],
  // The quieter secondary text (`text-ink/65`) sits on the sea glass page.
  ['ink at 65% on sea glass', over(color('ink'), color('seaglass'), 0.65), color('seaglass')],
];

const failures: string[] = [];
for (const [name, text, background] of pairs) {
  const ratio = contrast(text, background);
  if (ratio < AA_BODY) failures.push(`${name} is ${ratio.toFixed(2)}:1, needs ${AA_BODY}:1`);
}

// Saffron is too light to read as text on any of the app's backgrounds; it is for marks only.
for (const file of sourceFiles(SRC)) {
  if (readFileSync(file, 'utf8').includes('text-saffron')) {
    failures.push(`${file} uses text-saffron`);
  }
}

if (failures.length > 0) {
  for (const failure of failures) console.error(failure);
  process.exit(1);
}

console.log('contrast ok');
