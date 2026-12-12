// What the end-to-end run is wired to: its own database, ports and a test-only password.

/**
 * e2e-reset empties this database, and it refuses any name that does not start with magnetary_test or any host
 * but localhost. It has its own variable, so a TEST_DATABASE_URL exported for the server tests is never emptied.
 */
export const E2E_DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? 'postgres://magnetary:magnetary@localhost:5433/magnetary_test_e2e';

export const API_PORT = 4100;
export const WEB_PORT = 5273;
/** The fixture server standing in for Alchemy (Solana and Ethereum) and DefiLlama (server/scripts/crypto-stub.ts). */
export const STUB_PORT = 4200;
export const STUB_URL = `http://localhost:${STUB_PORT}`;

/** A password for this test run only, and its bcrypt hash (cost 4, so logging in stays fast). */
export const E2E_PASSWORD = 'e2e-pass';
export const E2E_PASSWORD_HASH = '$2b$04$UEE6YkEGG8tPtPZUQ0oB4uMxe.WVErv8UYKduqGPWEplbLIFebdAO';
