import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const run = promisify(execFile);
const serverDir = resolve(fileURLToPath(new URL('..', import.meta.url)));
const seedModule = join(serverDir, 'src', 'modules', 'money', 'seed');
const tmpRoot = join(serverDir, 'node_modules', '.tmp');

let workDir = '';

beforeAll(async () => {
  await mkdir(tmpRoot, { recursive: true });
  workDir = await mkdtemp(join(tmpRoot, 'seed-bundle-'));
});

afterAll(async () => {
  await rm(workDir, { recursive: true, force: true });
});

describe('seed module inside a bundle', () => {
  // Task 6 imports getUnrecordedId from seed.ts, and `npm run build` bundles it into the single
  // dist/index.js. In that bundle import.meta.url and process.argv[1] point at the same file, so
  // any "run when executed directly" guard in seed.ts would fire on every server boot.
  it('does not seed or connect to a database when the bundle is the entry point', async () => {
    const entry = join(workDir, 'entry.ts');
    await writeFile(
      entry,
      `import { getUnrecordedId, seedCategories } from '${seedModule}';\n` +
        'console.log(typeof seedCategories, typeof getUnrecordedId);\n',
    );
    await run(
      'npx',
      ['tsup', entry, '--format', 'esm', '--platform', 'node', '--out-dir', join(workDir, 'dist')],
      { cwd: serverDir },
    );

    const { stdout, stderr } = await run('node', [join(workDir, 'dist', 'entry.js')], {
      cwd: serverDir,
      env: { ...process.env, DATABASE_URL: 'postgres://nobody:nobody@127.0.0.1:1/unreachable' },
    });
    expect(stdout.trim()).toBe('function function');
    expect(stderr).toBe('');
  }, 60_000);
});
