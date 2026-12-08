import { fileURLToPath } from 'node:url';
import * as fontkit from 'fontkit';

const PACKAGE = '@fontsource-variable/geologica';
const LETTERS = 'əğışçöüƏĞİŞÇÖÜ';

function openSubset(subset: string): fontkit.Font {
  const file = fileURLToPath(
    import.meta.resolve(`${PACKAGE}/files/geologica-${subset}-wght-normal.woff2`),
  );
  const font = fontkit.openSync(file);
  if (!('hasGlyphForCodePoint' in font)) throw new Error(`${file} is a font collection`);
  return font;
}

const latin = openSubset('latin');
const latinExt = openSubset('latin-ext');

const missing = [...LETTERS].filter(
  (letter) =>
    !latin.hasGlyphForCodePoint(letter.codePointAt(0)!) &&
    !latinExt.hasGlyphForCodePoint(letter.codePointAt(0)!),
);
if (missing.length > 0) {
  console.error(`font is missing glyphs: ${missing.join(' ')}`);
  process.exit(1);
}

if (!latin.availableFeatures.includes('tnum')) {
  console.error('font has no tnum feature, switch to @fontsource-variable/onest');
  process.exit(1);
}

console.log('font ok');
