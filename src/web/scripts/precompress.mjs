// Writes a .br and a .gz beside every text file of a build (`node scripts/precompress.mjs dist`), so Caddy sends the
// smallest one as it is instead of compressing the file again for each visitor (docker/Caddyfile).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';

const folder = process.argv[2];
if (!folder) throw new Error('Which folder? node scripts/precompress.mjs dist');

for (const name of readdirSync(folder, { recursive: true })) {
  if (!/\.(js|css|html|svg)$/.test(name)) continue;
  const file = join(folder, name);
  const bytes = readFileSync(file);
  // Under a packet there is nothing to win.
  if (bytes.length < 1400) continue;
  writeFileSync(`${file}.br`, brotliCompressSync(bytes));
  writeFileSync(`${file}.gz`, gzipSync(bytes, { level: 9 }));
}
