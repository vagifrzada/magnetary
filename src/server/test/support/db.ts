import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

export type Db = NodePgDatabase<typeof schema>;
/** The database or a transaction handle. */
export type DbExecutor = Db | Parameters<Parameters<Db['transaction']>[0]>[0];

export function createDb(url: string): { db: Db; pool: Pool } {
  const pool = new Pool({ connectionString: url });
  // A client dropped by Postgres emits 'error' on the pool; without a listener Node exits.
  pool.on('error', () => {});
  return { db: drizzle({ client: pool, schema }), pool };
}
