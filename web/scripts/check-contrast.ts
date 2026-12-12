import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../src', import.meta.url));
const THEME = join(SRC, 'styles/theme.css');
const AA_BODY = 4.5;
/** The weakest `text-ink/NN` the app may use: 65 fails on blush and lilac. */
const MIN_SECONDARY = 72;
/** Colours for marks (bars, chart tones, tracks), too light or too saturated to read as text anywhere. */
const MARKS_ONLY = ['track', 'warn', 'butter-deep', 'blush-deep', 'lilac-deep', 'mint-deep', 'slate'];
/** The chart tones that tell categories apart, as in the Where it went donut. */
const CHART_TONES = ['butter-deep', 'blush-deep', 'lilac-deep', 'mint-deep', 'slate'];

type Rgb = [number, number, number];

/** The palette as the app uses it: every `--color-<name>: #rrggbb;` in the theme. */
function readPalette(): Record<string, Rgb> {
  const palette: Record<string, Rgb> = { white: [255, 255, 255] };
  for (const [, name, hex] of readFileSync(THEME, 'utf8').matchAll(
    /--color-([a-z-]+):\s*#([0-9a-f]{6})\b/gi,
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

/** `text` laid over `background` at the given opacity, as the browser paints `text-ink/72`. */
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

const pairs: [string, Rgb, Rgb][] = [];
const pair = (name: string, text: Rgb, background: Rgb) => pairs.push([name, text, background]);

// Ink and its secondary text (`text-ink/72`) on the page and on every light tile.
for (const surface of ['mist', 'white', 'butter', 'blush', 'lilac', 'mint']) {
  pair(`ink on ${surface}`, color('ink'), color(surface));
  pair(`ink at 72% on ${surface}`, over(color('ink'), color(surface), 0.72), color(surface));
}
for (const surface of ['mist', 'white', 'mint']) pair(`teal on ${surface}`, color('teal'), color(surface));
// The day-by-day calendar shades a day with ink at 12, 28 and 55 % over the butter tile; the numbers are ink on the first
// two (the 12 % shade is lighter than the 28 % one, which is checked) and white on the 55 % one.
pair('ink on ink at 28% over butter', color('ink'), over(color('ink'), color('butter'), 0.28));
pair('white on ink at 55% over butter', color('white'), over(color('ink'), color('butter'), 0.55));
// The dark tiles: white, white at 75 %, and the gain and loss tones.
for (const surface of ['teal', 'ink']) {
  pair(`white on ${surface}`, color('white'), color(surface));
  pair(`white at 75% on ${surface}`, over(color('white'), color(surface), 0.75), color(surface));
  pair(`gain on ${surface}`, color('gain'), color(surface));
  pair(`loss on ${surface}`, color('loss'), color(surface));
}
// Pomegranate never sits on blush or lilac (3.9:1).
for (const surface of ['white', 'mist', 'butter', 'mint']) {
  pair(`pomegranate on ${surface}`, color('pomegranate'), color(surface));
}

const failures: string[] = [];
for (const [name, text, background] of pairs) {
  const ratio = contrast(text, background);
  if (ratio < AA_BODY) failures.push(`${name} is ${ratio.toFixed(2)}:1, needs ${AA_BODY}:1`);
}

const marksOnlyText = new RegExp(String.raw`(?<![\w-])text-(${MARKS_ONLY.join('|')})(?![\w-])`, 'g');
// The category chart tones are fainter still on a coloured tile than on white (butter-deep is 1.4:1 on mint), so a
// file that draws them may only draw white tiles.
const chartToneMark = new RegExp(String.raw`(?<![\w-])(stroke|fill|bg)-(${CHART_TONES.join('|')})(?![\w-])`);
const colouredTile = /tone="(?!white")[a-z]+"/;
for (const file of sourceFiles(SRC)) {
  const source = readFileSync(file, 'utf8');
  if (chartToneMark.test(source) && colouredTile.test(source)) {
    failures.push(`${file} draws a category chart tone beside a coloured tile; keep those tones on white`);
  }
  source
    .split('\n')
    .forEach((line, index) => {
      const where = `${file}:${index + 1}`;
      for (const [, opacity] of line.matchAll(/text-ink\/(\d+)/g)) {
        if (Number(opacity) < MIN_SECONDARY) {
          failures.push(`${where} uses text-ink/${opacity}, needs ${MIN_SECONDARY} or more`);
        }
      }
      for (const [, name] of line.matchAll(marksOnlyText)) {
        failures.push(`${where} uses text-${name}, a colour for marks only`);
      }
      if (line.includes('text-pomegranate') && /(?<![\w-])bg-(blush|lilac)(?![\w-])/.test(line)) {
        failures.push(`${where} puts text-pomegranate on blush or lilac`);
      }
    });
}

if (failures.length > 0) {
  for (const failure of failures) console.error(failure);
  process.exit(1);
}

console.log('contrast ok');
