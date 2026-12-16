import type { UserRole } from '@magnetary/shared';

/** Who made the request, set by `requireAuth` from the session cookie. `timeZone` is the user's own, null for the app's. */
export type AuthContext = { userId: string; sessionId: string; role: UserRole; timeZone: string | null };

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}
