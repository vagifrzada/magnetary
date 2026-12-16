import { FamilyPatch, type FamilyMember, type LinkCreated } from '@magnetary/shared';
import { and, asc, eq, isNull, max } from 'drizzle-orm';
import { type RequestHandler, Router } from 'express';
import { z } from 'zod';
import type { AppDeps } from '../app';
import { authLinks, sessions, users } from '../db/auth';
import { HttpError } from '../errors';
import { createLink } from './links';
import { deleteUserSessions } from './sessions';

const IdParam = z.uuid();

/** 403 `forbidden` unless the logged-in user is the admin. Mounted after `requireAuth`. */
export const requireAdmin: RequestHandler = (req, _res, next) => {
  if (req.auth?.role !== 'admin') throw new HttpError(403, 'forbidden');
  next();
};

/** /api/admin: the family list, invite and reset links, and turning people off. Never anyone's own data. */
export function adminRouter(deps: AppDeps): Router {
  const router = Router();
  router.use(requireAdmin);

  router.get('/users', async (_req, res) => {
    const rows = await deps.db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
        disabledAt: users.disabledAt,
        createdAt: users.createdAt,
        lastSeenAt: max(sessions.createdAt),
      })
      .from(users)
      .leftJoin(sessions, eq(sessions.userId, users.id))
      .groupBy(users.id)
      .orderBy(asc(users.createdAt));
    const members: FamilyMember[] = rows.map(({ disabledAt, createdAt, lastSeenAt, ...row }) => ({
      ...row,
      disabled: disabledAt !== null,
      createdAt: createdAt.toISOString(),
      lastSeenAt: lastSeenAt ? new Date(lastSeenAt).toISOString() : null,
    }));
    res.json(members);
  });

  router.post('/invites', async (req, res) => {
    const token = await createLink(deps.db, { kind: 'invite', createdBy: req.auth!.userId, now: deps.clock.now() });
    const body: LinkCreated = { path: `/join/${token}` };
    res.status(201).json(body);
  });

  router.post('/users/:id/reset-link', async (req, res) => {
    const userId = IdParam.parse(req.params.id);
    const now = deps.clock.now();
    const token = await deps.db.transaction(async (tx) => {
      const [user] = await tx.select({ id: users.id }).from(users).where(eq(users.id, userId));
      if (!user) throw new HttpError(404, 'not_found');
      // Only the newest reset link of a user works.
      await tx
        .update(authLinks)
        .set({ usedAt: now })
        .where(and(eq(authLinks.userId, userId), eq(authLinks.kind, 'reset'), isNull(authLinks.usedAt)));
      return createLink(tx, { kind: 'reset', userId, createdBy: req.auth!.userId, now });
    });
    const body: LinkCreated = { path: `/reset/${token}` };
    res.status(201).json(body);
  });

  router.patch('/users/:id', async (req, res) => {
    const userId = IdParam.parse(req.params.id);
    const { disabled } = FamilyPatch.parse(req.body);
    if (userId === req.auth!.userId) throw new HttpError(409, 'cannot_disable_self');
    await deps.db.transaction(async (tx) => {
      const [user] = await tx
        .update(users)
        .set({ disabledAt: disabled ? deps.clock.now() : null })
        .where(eq(users.id, userId))
        .returning({ id: users.id });
      if (!user) throw new HttpError(404, 'not_found');
      if (disabled) await deleteUserSessions(tx, userId);
    });
    res.status(204).end();
  });

  return router;
}
