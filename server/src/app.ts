import cookieParser from 'cookie-parser';
import { sql } from 'drizzle-orm';
import express from 'express';
import { accountsRouter } from './accounts/routes';
import { authRouter } from './auth/routes';
import { requireAuth } from './auth/sessions';
import { billsRouter } from './bills/routes';
import { boardRouter } from './board/routes';
import { categoriesRouter } from './categories/routes';
import type { Clock } from './clock';
import { daysRouter } from './days/routes';
import type { Db } from './db/client';
import { errorHandler, HttpError } from './errors';
import { serverModules } from './modules';
import { assertModules, moduleDepsOf, mountModules } from './modules/runtime';
import type { ModuleEnv, ServerModule } from './modules/types';
import { reportsRouter } from './reports/routes';
import { transactionsRouter } from './transactions/routes';
import { walletsRouter } from './wallets/routes';

export type AppDeps = {
  db: Db;
  clock: Clock;
  fetchImpl: typeof fetch;
  env: ModuleEnv;
  passwordHash: string;
  secureCookies: boolean;
  /** Queues a wallet for syncing; the server entry point wires it, tests leave it out. */
  enqueueSync?: (walletId: string) => void;
};

export function createApp(deps: AppDeps, modules: readonly ServerModule[] = serverModules): express.Express {
  assertModules(modules);
  const app = express();
  app.use(express.json());
  app.use(cookieParser());

  // Public: health and login (logout and me check the session themselves).
  app.get('/api/health', async (_req, res) => {
    try {
      await deps.db.execute(sql`select 1`);
      res.json({ ok: true, db: true });
    } catch {
      res.status(503).json({ ok: false, db: false });
    }
  });
  app.use('/api/auth', authRouter(deps));

  // Everything else under /api needs a session.
  app.use('/api', requireAuth(deps));
  app.use('/api/categories', categoriesRouter(deps));
  app.use('/api/accounts', accountsRouter(deps));
  app.use('/api', transactionsRouter(deps));
  app.use('/api', daysRouter(deps));
  app.use('/api/bills', billsRouter(deps));
  app.use('/api/board', boardRouter(deps));
  app.use('/api', reportsRouter(deps));
  app.use('/api', walletsRouter(deps));
  mountModules(app, moduleDepsOf(deps, modules));
  app.use('/api', () => {
    throw new HttpError(404, 'not_found');
  });

  app.use(errorHandler);
  return app;
}
