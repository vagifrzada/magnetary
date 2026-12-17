import { hashPassword } from '../src/auth/password';
import { setPassword, userByEmail } from '../src/auth/users';
import { loadConfig } from '../src/config';
import { createDb } from '../src/db/client';

// `npm run set-password -w server -- <email> '<password>'`: sets anyone's password and ends their sessions. The way
// back in when the admin is locked out, since nothing is ever emailed.
const [email, password] = process.argv.slice(2);
if (!email || !password) {
  console.error("Usage: npm run set-password -w server -- <email> '<password>'");
  process.exit(1);
}
const { db, pool } = createDb(loadConfig().databaseUrl);
try {
  const user = await userByEmail(db, email);
  if (!user) {
    console.error(`No user has the email ${email}.`);
    process.exitCode = 1;
  } else {
    await setPassword(db, user.id, await hashPassword(password));
    console.log(`Password set for ${user.email}; their sessions ended.`);
  }
} finally {
  await pool.end();
}
