import { defineConfig, devices } from '@playwright/test';
import { API_PORT, E2E_DATABASE_URL, E2E_PASSWORD_HASH, STUB_PORT, STUB_URL, WEB_PORT } from './e2e/env';

const iPhone = devices['iPhone 13'];
/** Out of the way of a normal build in dist/. */
const BUNDLE = 'node_modules/.e2e-dist';

/*
 * The real app on a phone: the API on its own port and database (reset first, with fixture rates and
 * no outbound jobs), Vite in front of it, and one test at a time, because every spec starts by
 * resetting the shared database. The crypto providers are a local stub serving the recorded fixtures,
 * and the API is pointed at it with dummy keys, so no run can reach a live API or use a real key.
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
      name: 'crypto-stub',
      command: 'tsx scripts/crypto-stub.ts',
      cwd: '../server',
      url: `http://localhost:${STUB_PORT}/health`,
      env: { CRYPTO_STUB_PORT: String(STUB_PORT) },
      reuseExistingServer: false,
    },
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
        // Set here because variables in the environment win over the root .env, which may hold real keys.
        HELIUS_API_KEY: 'e2e',
        ALCHEMY_API_KEY: 'e2e',
        HELIUS_RPC_URL: `${STUB_URL}/helius`,
        ALCHEMY_URL_TEMPLATE: `${STUB_URL}/alchemy/{slug}`,
        LLAMA_URL: `${STUB_URL}/llama`,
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
