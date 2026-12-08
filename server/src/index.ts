import { createApp } from './app';
import { systemClock } from './clock';
import { loadConfig } from './config';
import { createDb, runMigrations } from './db/client';

const config = loadConfig();
if (!config.passwordHash) {
  throw new Error("BOARD_PASSWORD_HASH is not set. Run npm run hash-password -w server -- '<password>' and put the hash in .env.");
}

const { db } = createDb(config.databaseUrl);
await runMigrations(db);

const app = createApp({
  db,
  clock: systemClock(config.appTz),
  passwordHash: config.passwordHash,
  secureCookies: config.secureCookies,
  fetchImpl: fetch,
});

app.listen(config.port, (error) => {
  if (error) throw error;
  console.log(`Board API listening on http://localhost:${config.port}`);
});
