import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: './test/global-setup.ts',
    setupFiles: ['./test/setup.ts'],
    // Files share one database, so they run one at a time. Each file keeps its own
    // module graph (vi.mock, the per-file pool closed in setup.ts).
    fileParallelism: false,
    isolate: true,
  },
});
