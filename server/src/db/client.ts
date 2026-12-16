import { fileURLToPath } from 'node:url';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import * as schema from './schema';

export type Db = NodePgDatabase<typeof schema>;
/** The database or a transaction handle, so functions compose inside `db.transaction`. */
export type DbExecutor = Db | Parameters<Parameters<Db['transaction']>[0]>[0];

/** `server/drizzle`, resolved from this source file. A bundled build must pass its own folder. */
export const migrationsFolder = fileURLToPath(new URL('../../drizzle', import.meta.url));

export function createDb(url: string): { db: Db; pool: Pool } {
  const pool = new Pool({ connectionString: url });
  // An idle client dropped by Postgres emits 'error' on the pool; without a listener Node exits.
  pool.on('error', (error) => console.error('[db] idle client error:', error.message));
  const db = drizzle({ client: pool, schema });
  return { db, pool };
}

export async function runMigrations(db: Db, folder: string = migrationsFolder): Promise<void> {
  await migrate(db, { migrationsFolder: folder });
}
