import { fileURLToPath } from 'node:url';
import * as fontkit from 'fontkit';

// The package and its file prefix can be given to try another font: `check-font.ts <package> <filePrefix>`.
const PACKAGE = process.argv[2] ?? '@fontsource-variable/onest';
const FILE_PREFIX = process.argv[3] ?? 'onest';
// Every Azerbaijani letter, plus the manat sign, the typographic apostrophe and the minus.
const GLYPHS = 'əğışçöüƏĞİŞÇÖÜ₼’−';
const HEAVIEST_NEEDED = 800;

function openSubset(subset: string): fontkit.Font {
  const file = fileURLToPath(
    import.meta.resolve(`${PACKAGE}/files/${FILE_PREFIX}-${subset}-wght-normal.woff2`),
  );
  const font = fontkit.openSync(file);
  if (!('hasGlyphForCodePoint' in font)) throw new Error(`${file} is a font collection`);
  return font;
}

const latin = openSubset('latin');
const latinExt = openSubset('latin-ext');

const failures: string[] = [];

const missing = [...GLYPHS].filter(
  (glyph) =>
    !latin.hasGlyphForCodePoint(glyph.codePointAt(0)!) &&
    !latinExt.hasGlyphForCodePoint(glyph.codePointAt(0)!),
);
if (missing.length > 0) failures.push(`font is missing glyphs: ${missing.join(' ')}`);

if (!latin.availableFeatures.includes('tnum')) failures.push('font has no tabular figures (tnum)');

const heaviest = latin.variationAxes.wght?.max ?? 0;
if (heaviest < HEAVIEST_NEEDED) {
  failures.push(`font’s heaviest weight is ${heaviest}, needs ${HEAVIEST_NEEDED}`);
}

if (failures.length > 0) {
  for (const failure of failures) console.error(failure);
  process.exit(1);
}

console.log('font ok');
