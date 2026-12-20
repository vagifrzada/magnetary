import {
  LocateBody,
  PasswordChange,
  ProfilePatch,
  SettingsPatch,
  type SessionsView,
  type WeatherPlace,
} from '@magnetary/shared';
import { and, desc, eq } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import type { AppDeps } from '../app';
import { sessions, users } from '../db/auth';
import { HttpError, isUniqueViolation } from '../errors';
import { deviceLabel, deviceParts } from './device';
import { createLoginLimiter } from './limiter';
import { createLocator } from './locate';
import { loadMe } from './me';
import { hashPassword, verifyPassword } from './password';
import { loadSettings, saveSettings, settingsView } from './settings';
import { deleteUserSessions } from './sessions';

/** /api/account: the logged-in user's own profile, password, signed-in devices and settings. Mounted after `requireAuth`. */
export function accountRouter(deps: AppDeps): Router {
  const router = Router();
  const wrongPasswords = createLoginLimiter(deps.clock, 5);
  const locate = createLocator(deps.fetchImpl);

  router.patch('/profile', async (req, res) => {
    const { name, email } = ProfilePatch.parse(req.body);
    try {
      await deps.db
        .update(users)
        .set({ ...(name === undefined ? {} : { name }), ...(email === undefined ? {} : { email }) })
        .where(eq(users.id, req.auth!.userId));
    } catch (error) {
      if (isUniqueViolation(error)) throw new HttpError(409, 'email_taken');
      throw error;
    }
    res.json(await loadMe(deps.db, deps.env, deps.llm ?? null, req.auth!.userId));
  });

  // 400, never 401: the web app sends every 401 to the login page.
  router.post('/password', async (req, res) => {
    const { userId, sessionId } = req.auth!;
    if (wrongPasswords.isBlocked(userId)) throw new HttpError(429, 'too_many_attempts');
    const { current, next } = PasswordChange.parse(req.body);
    const [user] = await deps.db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, userId));
    if (!(await verifyPassword(current, user!.passwordHash))) {
      wrongPasswords.recordFailure(userId);
      throw new HttpError(400, 'wrong_password');
    }
    wrongPasswords.reset(userId);
    const passwordHash = await hashPassword(next);
    await deps.db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash }).where(eq(users.id, userId));
      await deleteUserSessions(tx, userId, sessionId);
    });
    res.status(204).end();
  });

  router.get('/sessions', async (req, res) => {
    const rows = await deps.db
      .select()
      .from(sessions)
      .where(eq(sessions.userId, req.auth!.userId))
      .orderBy(desc(sessions.createdAt));
    const view: SessionsView = {
      sessions: rows.map((row) => ({
        id: row.id,
        device: deviceLabel(row.userAgent),
        ...deviceParts(row.userAgent),
        createdAt: row.createdAt.toISOString(),
        lastUsedAt: row.lastUsedAt.toISOString(),
        current: row.id === req.auth!.sessionId,
      })),
    };
    res.json(view);
  });

  router.delete('/sessions/:id', async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    if (!id.success) throw new HttpError(404, 'not_found');
    if (id.data === req.auth!.sessionId) throw new HttpError(409, 'current_session');
    const ended = await deps.db
      .delete(sessions)
      .where(and(eq(sessions.id, id.data), eq(sessions.userId, req.auth!.userId)))
      .returning({ id: sessions.id });
    if (ended.length === 0) throw new HttpError(404, 'not_found');
    res.status(204).end();
  });

  router.delete('/sessions', async (req, res) => {
    await deleteUserSessions(deps.db, req.auth!.userId, req.auth!.sessionId);
    res.status(204).end();
  });

  router.get('/settings', async (req, res) => {
    res.json(settingsView(await loadSettings(deps.db, req.auth!.userId), deps.env));
  });

  router.patch('/settings', async (req, res) => {
    const patch = SettingsPatch.parse(req.body);
    res.json(settingsView(await saveSettings(deps.db, req.auth!.userId, patch), deps.env));
  });

  // The web app calls this on every load: the device's zone, and the place of its IP while the weather is automatic.
  router.post('/locate', async (req, res) => {
    const { timeZone } = LocateBody.parse(req.body);
    const { userId } = req.auth!;
    const settings = await loadSettings(deps.db, userId);
    const patch: SettingsPatch = {};
    if (settings.timeZone !== timeZone) patch.timeZone = timeZone;
    if (settings.weatherAuto) {
      const place = await locate(req.ip);
      if (place && !samePlace(place, settings.weather)) patch.weather = place;
    }
    const saved = Object.keys(patch).length > 0 ? await saveSettings(deps.db, userId, patch) : settings;
    res.json(settingsView(saved, deps.env));
  });

  return router;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

function samePlace(a: WeatherPlace, b: WeatherPlace | null): boolean {
  return (
    b !== null &&
    a.name === b.name &&
    a.timeZone === b.timeZone &&
    round2(a.latitude) === round2(b.latitude) &&
    round2(a.longitude) === round2(b.longitude)
  );
}
