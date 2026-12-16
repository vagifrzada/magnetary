import { revokeSessions } from '../src/auth/sessions';
import { userByEmail } from '../src/auth/users';
import { loadConfig } from '../src/config';
import { createDb } from '../src/db/client';

// `npm run revoke-sessions -w server [-- --user <email>]`: logs everybody (or one user) out of the database named by
// DATABASE_URL.
const at = process.argv.indexOf('--user');
const email = at === -1 ? undefined : process.argv[at + 1];
const { db, pool } = createDb(loadConfig().databaseUrl);
try {
  let userId: string | undefined;
  if (email !== undefined) {
    const user = await userByEmail(db, email);
    if (!user) throw new Error(`No user has the email ${email}.`);
    userId = user.id;
  }
  const ended = await revokeSessions(db, userId);
  console.log(`Ended ${ended} ${ended === 1 ? 'session' : 'sessions'}.`);
} finally {
  await pool.end();
}
