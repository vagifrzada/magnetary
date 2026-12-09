import { defineConfig, devices } from '@playwright/test';
import { API_PORT, E2E_DATABASE_URL, E2E_PASSWORD_HASH, WEB_PORT } from './e2e/env';

const iPhone = devices['iPhone 13'];
/** Out of the way of a normal build in dist/. */
const BUNDLE = 'node_modules/.e2e-dist';

/*
 * The real app on a phone: the API on its own port and database (reset first, with fixture rates and
 * no outbound jobs), Vite in front of it, and one test at a time, because every spec starts by
 * resetting the shared database.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: true,
  reporter: 'list',
  timeout: 120_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...iPhone, defaultBrowserType: 'chromium' } },
    {
      name: 'chromium-reduced-motion',
      use: { ...iPhone, defaultBrowserType: 'chromium', reducedMotion: 'reduce' },
    },
    // iPhone 13 defaults to WebKit, the engine closest to Safari on iOS.
    { name: 'webkit', use: { ...iPhone } },
  ],
  webServer: [
    {
      name: 'api',
      command: 'tsx scripts/e2e-reset.ts && tsx src/index.ts',
      cwd: '../server',
      url: `http://localhost:${API_PORT}/api/health`,
      env: {
        TEST_DATABASE_URL: E2E_DATABASE_URL,
        DATABASE_URL: E2E_DATABASE_URL,
        PORT: String(API_PORT),
        BOARD_PASSWORD_HASH: E2E_PASSWORD_HASH,
        BOARD_JOBS: 'off',
        APP_TZ: 'Asia/Baku',
        COOKIE_SECURE: 'false',
      },
      reuseExistingServer: false,
    },
    {
      name: 'web',
      // The production bundle, as the owner will run it, served with the same /api proxy.
      command: `vite build --outDir ${BUNDLE} && vite preview --outDir ${BUNDLE} --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      env: { API_TARGET: `http://localhost:${API_PORT}` },
      reuseExistingServer: false,
    },
  ],
});
