import { JoinBody, LoginBody, type LinkView, ResetBody } from '@magnetary/shared';
import { eq } from 'drizzle-orm';
import { type CookieOptions, type Response, Router } from 'express';
import type { AppDeps } from '../app';
import { authLinks, users } from '../db/auth';
import { HttpError } from '../errors';
import { seedNewUser } from '../modules/runtime';
import type { ModuleDeps } from '../modules/types';
import { consumeLink, peekLink } from './links';
import { loadMe } from './me';
import { createLoginLimiter } from './limiter';
import { hashPassword, verifyPassword } from './password';
import { createSession, deleteSession, requireAuth, SESSION_COOKIE, SESSION_TTL_MS, sessionToken } from './sessions';
import { createUser, setPassword, userByEmail } from './users';

/** Sent by the desktop app on login (`desktop`), which then answers the token in the body instead of a cookie. */
export const CLIENT_HEADER = 'x-magnetary-client';

/** Compared against when the email has no user, so the response time doesn't tell which emails exist. */
const DUMMY_HASH = '$2b$12$E1HHDMprgCAdtR1xM5kdHes7zOn/E5KbBfO.Z/AzDYP3LWyJrb1GO';

/** /api/auth: login, logout, the current user, and the one-time invite and reset links. */
export function authRouter(deps: AppDeps, moduleDeps: ModuleDeps): Router {
  const router = Router();
  const byIp = createLoginLimiter(deps.clock, 5);
  const byEmail = createLoginLimiter(deps.clock, 10);
  const cookie: CookieOptions = { httpOnly: true, sameSite: 'lax', secure: deps.secureCookies, path: '/' };
  const startSession = (res: Response, token: string) =>
    res.cookie(SESSION_COOKIE, token, { ...cookie, maxAge: SESSION_TTL_MS });

  router.post('/login', async (req, res) => {
    const ip = `ip:${req.ip ?? ''}`;
    if (byIp.isBlocked(ip)) throw new HttpError(429, 'too_many_attempts');
    const { email, password } = LoginBody.parse(req.body);
    if (byEmail.isBlocked(email)) throw new HttpError(429, 'too_many_attempts');
    const user = await userByEmail(deps.db, email);
    const hash = user && user.passwordHash !== '' ? user.passwordHash : DUMMY_HASH;
    const matches = await verifyPassword(password, hash);
    if (!user || user.passwordHash === '' || !matches || user.disabledAt !== null) {
      byIp.recordFailure(ip);
      byEmail.recordFailure(email);
      throw new HttpError(401, 'invalid_credentials');
    }
    byIp.reset(ip);
    byEmail.reset(email);
    const token = await createSession(deps.db, user.id, deps.clock.now(), req.get('user-agent'));
    // The desktop app keeps the token itself and sends it as a bearer header; a browser gets the cookie.
    if (req.get(CLIENT_HEADER) === 'desktop') {
      res.json({ token });
      return;
    }
    startSession(res, token);
    res.status(204).end();
  });

  router.post('/logout', requireAuth(deps), async (req, res) => {
    const carried = sessionToken(req);
    if (carried) await deleteSession(deps.db, carried.token);
    if (!carried?.bearer) res.clearCookie(SESSION_COOKIE, cookie);
    res.status(204).end();
  });

  router.get('/me', requireAuth(deps), async (req, res) => {
    res.json(await loadMe(deps.db, deps.env, deps.llm ?? null, req.auth!.userId));
  });

  router.get('/links/:token', async (req, res) => {
    const link = await peekLink(deps.db, req.params.token, deps.clock.now());
    if (!link) throw new HttpError(410, 'link_expired');
    let email: string | null = null;
    if (link.userId) {
      const [user] = await deps.db.select({ email: users.email }).from(users).where(eq(users.id, link.userId));
      email = user?.email ?? null;
    }
    const view: LinkView = { kind: link.kind, email };
    res.json(view);
  });

  router.post('/join', async (req, res) => {
    const { token, name, email, password } = JoinBody.parse(req.body);
    const passwordHash = await hashPassword(password);
    const now = deps.clock.now();
    const sessionToken = await deps.db.transaction(async (tx) => {
      const link = await consumeLink(tx, token, 'invite', now);
      const user = await createUser(tx, { email, name, passwordHash, role: 'member' });
      await tx.update(authLinks).set({ userId: user.id }).where(eq(authLinks.id, link.id));
      await seedNewUser(moduleDeps, { db: tx, userId: user.id, clock: deps.clock });
      return createSession(tx, user.id, now, req.get('user-agent'));
    });
    startSession(res, sessionToken);
    res.status(201).end();
  });

  router.post('/reset', async (req, res) => {
    const { token, password } = ResetBody.parse(req.body);
    const passwordHash = await hashPassword(password);
    const now = deps.clock.now();
    const sessionToken = await deps.db.transaction(async (tx) => {
      const link = await consumeLink(tx, token, 'reset', now);
      if (!link.userId) throw new HttpError(410, 'link_expired');
      await setPassword(tx, link.userId, passwordHash);
      return createSession(tx, link.userId, now, req.get('user-agent'));
    });
    startSession(res, sessionToken);
    res.status(204).end();
  });

  return router;
}
