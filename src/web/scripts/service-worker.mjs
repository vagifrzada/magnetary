// Writes sw.js into a build (`node scripts/service-worker.mjs dist`): scripts/sw.template.js with the build's files and
// a version made from what is in them. The Mac app carries its own files, so its build never runs this.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';

const folder = process.argv[2];
if (!folder) throw new Error('Which folder? node scripts/service-worker.mjs dist');

const names = readdirSync(folder, { recursive: true })
  .map((name) => name.split(sep).join('/'))
  .filter((name) => name !== 'sw.js' && !/\.(br|gz|map)$/.test(name) && statSync(join(folder, name)).isFile())
  .sort();
const template = readFileSync(new URL('./sw.template.js', import.meta.url), 'utf8');
const hash = createHash('sha256').update(template);
for (const name of names) hash.update(name).update(readFileSync(join(folder, name)));

writeFileSync(
  join(folder, 'sw.js'),
  template
    .replace('__VERSION__', hash.digest('hex').slice(0, 12))
    .replace('__FILES__', JSON.stringify(names.map((name) => `/${name}`))),
);
