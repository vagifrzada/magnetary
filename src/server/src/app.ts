import cookieParser from 'cookie-parser';
import { sql } from 'drizzle-orm';
import express from 'express';
import { accountRouter } from './auth/accountRoutes';
import { adminRouter } from './auth/adminRoutes';
import { authRouter } from './auth/routes';
import { requireAuth } from './auth/sessions';
import type { Clock } from './clock';
import { appCors } from './cors';
import type { Db } from './db/client';
import { errorHandler, HttpError } from './errors';
import type { Llm } from './llm';
import { serverModules } from './modules';
import { assertModules, moduleDepsOf, mountModules } from './modules/runtime';
import type { ModuleEnv, ServerModule } from './modules/types';

export type AppDeps = {
  db: Db;
  clock: Clock;
  fetchImpl: typeof fetch;
  env: ModuleEnv;
  secureCookies: boolean;
  /** The model behind `LLM_*`; null or left out without `LLM_PROVIDER`. */
  llm?: Llm | null;
};

export function createApp(deps: AppDeps, modules: readonly ServerModule[] = serverModules): express.Express {
  assertModules(modules);
  const app = express();
  // Caddy (docker/Caddyfile) is the one hop in front and sets X-Forwarded-For to the client's address, so req.ip is real.
  app.set('trust proxy', 1);
  // Before everything else, so a preflight never meets the session check.
  app.use('/api', appCors());
  app.use(express.json());
  app.use(cookieParser());

  // Public: health, login and the one-time links (logout and me check the session themselves).
  app.get('/api/health', async (_req, res) => {
    try {
      await deps.db.execute(sql`select 1`);
      res.json({ ok: true, db: true });
    } catch {
      res.status(503).json({ ok: false, db: false });
    }
  });
  const moduleDeps = moduleDepsOf(deps, modules);
  app.use('/api/auth', authRouter(deps, moduleDeps));

  // Everything else under /api needs a session.
  app.use('/api', requireAuth(deps));
  app.use('/api/account', accountRouter(deps));
  app.use('/api/admin', adminRouter(deps));
  mountModules(app, moduleDeps);
  app.use('/api', () => {
    throw new HttpError(404, 'not_found');
  });

  app.use(errorHandler);
  return app;
}
