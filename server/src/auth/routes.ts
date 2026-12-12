import { LoginBody } from '@magnetary/shared';
import { type CookieOptions, Router } from 'express';
import type { AppDeps } from '../app';
import { HttpError } from '../errors';
import { createLoginLimiter } from './limiter';
import { verifyPassword } from './password';
import { createSession, deleteSession, requireAuth, SESSION_COOKIE, SESSION_TTL_MS } from './sessions';

export function authRouter(deps: AppDeps): Router {
  const router = Router();
  const limiter = createLoginLimiter(deps.clock);
  const cookie: CookieOptions = { httpOnly: true, sameSite: 'lax', secure: deps.secureCookies, path: '/' };

  router.post('/login', async (req, res) => {
    if (limiter.isBlocked(req)) throw new HttpError(429, 'too_many_attempts');
    const { password } = LoginBody.parse(req.body);
    if (!(await verifyPassword(password, deps.passwordHash))) {
      limiter.recordFailure(req);
      throw new HttpError(401, 'invalid_password');
    }
    limiter.reset(req);
    const token = await createSession(deps.db, deps.clock.now(), deps.passwordHash);
    res.cookie(SESSION_COOKIE, token, { ...cookie, maxAge: SESSION_TTL_MS });
    res.status(204).end();
  });

  router.post('/logout', requireAuth(deps), async (req, res) => {
    await deleteSession(deps.db, req.cookies[SESSION_COOKIE]);
    res.clearCookie(SESSION_COOKIE, cookie);
    res.status(204).end();
  });

  router.get('/me', requireAuth(deps), (_req, res) => {
    res.json({ ok: true });
  });

  return router;
}
