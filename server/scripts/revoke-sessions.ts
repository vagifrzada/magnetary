import { revokeSessions } from '../src/auth/sessions';
import { loadConfig } from '../src/config';
import { createDb } from '../src/db/client';

// `npm run revoke-sessions -w server`: logs everybody out of the database named by DATABASE_URL.
const { db, pool } = createDb(loadConfig().databaseUrl);
try {
  const ended = await revokeSessions(db);
  console.log(`Ended ${ended} ${ended === 1 ? 'session' : 'sessions'}.`);
} finally {
  await pool.end();
}
