import { z } from 'zod';
import type { SettingsView } from './settings';

export const USER_ROLES = ['admin', 'member'] as const;
export type UserRole = (typeof USER_ROLES)[number];

/** A login name: trimmed and lowercased, so ` Owner@X.com ` and `owner@x.com` are the same account. */
export const Email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email.').max(254));
/** bcrypt reads at most 72 bytes, so a longer password would be cut silently. */
export const NewPassword = z
  .string()
  .min(8, 'Use at least 8 characters.')
  .refine((value) => new TextEncoder().encode(value).length <= 72, 'Use at most 72 bytes.');
export const UserName = z.string().trim().min(1, 'Enter a name.').max(60);

export const LoginBody = z.object({ email: Email, password: z.string().min(1).max(200) });
export type LoginBody = z.infer<typeof LoginBody>;

export const JoinBody = z.object({ token: z.string().min(1), name: UserName, email: Email, password: NewPassword });
export type JoinBody = z.infer<typeof JoinBody>;

export const ResetBody = z.object({ token: z.string().min(1), password: NewPassword });
export type ResetBody = z.infer<typeof ResetBody>;

export type MeUser = { id: string; email: string; name: string; role: UserRole };
/** Whether this server has a model (`LLM_PROVIDER`) and whether it hears audio, so the web knows what to show. */
export type MeLlm = { available: boolean; audio: boolean };
/** `GET /api/auth/me`: who is logged in, with their settings (`SettingsView`) and what the assistant can do. */
export type MeView = { user: MeUser; llm: MeLlm } & SettingsView;

export type LinkView = { kind: 'invite' | 'reset'; email: string | null };
/** `/join/<token>` or `/reset/<token>`; the web app puts its own origin in front. */
export type LinkCreated = { path: string };

export type FamilyMember = {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  disabled: boolean;
  createdAt: string;
  lastSeenAt: string | null;
};

export const FamilyPatch = z.object({ disabled: z.boolean() });
export type FamilyPatch = z.infer<typeof FamilyPatch>;

/** Phase 1 changes only the name; email and password come with the rest of the profile. */
export const ProfilePatch = z
  .strictObject({ name: UserName.optional(), email: Email.optional() })
  .refine((patch) => patch.name !== undefined || patch.email !== undefined, 'Nothing to change.');
export type ProfilePatch = z.infer<typeof ProfilePatch>;

/** `POST /api/account/password`: 400 `wrong_password` when `current` is wrong; ends every other session. */
export const PasswordChange = z.strictObject({ current: z.string().min(1).max(200), next: NewPassword });
export type PasswordChange = z.infer<typeof PasswordChange>;

/** One signed-in browser of the user, for `GET /api/account/sessions`. */
export type SessionView = {
  id: string;
  /** Read from the user agent, for example "Chrome on macOS"; "Unknown device" without one. */
  device: string;
  /** The browser and the system alone, so the web app can write the label in the user's language. */
  browser: string | null;
  system: string | null;
  createdAt: string;
  lastUsedAt: string;
  /** The session making this request. */
  current: boolean;
};
export type SessionsView = { sessions: SessionView[] };
