import { sql } from 'drizzle-orm';
import express from 'express';
import type { Clock } from './clock';
import type { Db } from './db/client';
import { errorHandler } from './errors';

export type AppDeps = {
  db: Db;
  clock: Clock;
  passwordHash: string;
  secureCookies: boolean;
  fetchImpl: typeof fetch;
};

export function createApp(deps: AppDeps): express.Express {
  const app = express();
  app.use(express.json());

  app.get('/api/health', async (_req, res) => {
    try {
      await deps.db.execute(sql`select 1`);
      res.json({ ok: true, db: true });
    } catch {
      res.status(503).json({ ok: false, db: false });
    }
  });

  app.use(errorHandler);
  return app;
}
