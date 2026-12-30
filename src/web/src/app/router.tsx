import type { MeView } from '@magnetary/shared';
import { createBrowserRouter, redirect, useLoaderData, type DataRouter, type RouteObject } from 'react-router';
import { linkLoader } from './auth/links';
import { api, ApiError, CHECK_TIMEOUT_MS, setUnauthorizedHandler } from '../lib/api';
import { useT } from '../lib/i18n';
import { MeProvider } from '../lib/me';
import { page } from '../lib/page';
import { setNavigator } from '../lib/platform';
import { ModulesProvider } from '../modules/context';
import { webModules } from '../modules';
import { offlineEnabled } from '../offline';
import { startConnection } from '../offline/connection';
import { readSavedMe, saveMe } from '../offline/store';
import { isUnreachable } from '../offline/unreachable';
import type { WebModule } from '../modules/types';
import { AppShell } from './AppShell';
import { messages } from './messages';
import { NotFoundPage } from './NotFoundPage';
import { RootError } from './RootError';
import { SessionError } from './SessionError';

/** How long the opening screen waits for the server on a device that can open on what it saved. */
const OPEN_TIMEOUT_MS = 2_000;

/** Sends a visitor without a session to the login page and gives the layout who is logged in. Any other failure is reported to the layout. */
async function requireSession(): Promise<{ me: MeView } | { me: null }> {
  const timeoutMs = offlineEnabled() && readSavedMe() ? OPEN_TIMEOUT_MS : CHECK_TIMEOUT_MS;
  try {
    const me = await api<MeView>('/api/auth/me', { timeoutMs });
    if (offlineEnabled()) saveMe(me);
    return { me };
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) throw redirect('/login');
    // Offline mode opens on the `me` this device last saw when the server can't be reached.
    if (offlineEnabled() && isUnreachable(error)) {
      const saved = readSavedMe();
      if (saved) return { me: saved };
    }
    return { me: null };
  }
}

/** The app shell, or the error screen when the session check could not be answered. */
function SessionGate({ modules }: { modules: readonly WebModule[] }) {
  const { me } = useLoaderData<typeof requireSession>();
  return me ? (
    <MeProvider me={me}>
      <ModulesProvider modules={modules}>
        <AppShell />
      </ModulesProvider>
    </MeProvider>
  ) : (
    <SessionError />
  );
}

function Loading() {
  const t = useT(messages);
  return (
    <p role="status" className="p-6 text-ink">
      {t.loading}
    </p>
  );
}

/**
 * The login, join and reset pages, then every module's routes and the Settings hub with its shell pages inside the session gate, and
 * the not-found page for the rest.
 */
export function createRoutes(modules: readonly WebModule[] = webModules): RouteObject[] {
  return [
    {
      // Any error no page handles ends here rather than on React Router's developer screen.
      errorElement: <RootError />,
      children: [
        { ...page('/login', () => import('./auth/LoginPage').then((m) => m.LoginPage)), HydrateFallback: Loading },
        {
          ...page('/join/:token', () => import('./auth/JoinPage').then((m) => m.JoinPage)),
          loader: linkLoader,
          HydrateFallback: Loading,
        },
        {
          ...page('/reset/:token', () => import('./auth/ResetPage').then((m) => m.ResetPage)),
          loader: linkLoader,
          HydrateFallback: Loading,
        },
        {
          element: <SessionGate modules={modules} />,
          loader: requireSession,
          // The router would ask who is logged in again on every change of the query (`?month=`, `?date=`, `?tab=`) and
          // hold the page until the answer. Only a reload of `me` (`useRevalidator`), which stays on the address, asks.
          shouldRevalidate: ({ currentUrl, nextUrl, defaultShouldRevalidate }) =>
            defaultShouldRevalidate && currentUrl.href === nextUrl.href,
          HydrateFallback: Loading,
          children: [
            ...modules.flatMap((module) => module.routes),
            page('/settings', () => import('./settings/SettingsPage').then((m) => m.SettingsPage)),
            page('/settings/profile', () => import('./settings/ProfilePage').then((m) => m.ProfilePage)),
            page('/settings/appearance', () => import('./settings/AppearancePage').then((m) => m.AppearancePage)),
            page('/settings/region', () => import('./settings/RegionPage').then((m) => m.RegionPage)),
            page('/settings/home', () => import('./settings/HomeSettingsPage').then((m) => m.HomeSettingsPage)),
            page('/settings/family', () => import('./settings/FamilyPage').then((m) => m.FamilyPage)),
            { path: '*', element: <NotFoundPage /> },
          ],
        },
      ],
    },
  ];
}

export const routes = createRoutes();

/** A 401 from any later request sends the user back to the login page. */
export function redirectToLoginOnUnauthorized(router: Pick<DataRouter, 'state' | 'navigate'>): void {
  setUnauthorizedHandler(() => {
    if (router.state.location.pathname === '/login') return;
    void router.navigate('/login', { replace: true });
  });
}

export function createAppRouter(): DataRouter {
  // Offline mode watches every answer of `api()` from the first request (the session check) on.
  if (offlineEnabled()) startConnection();
  const router = createBrowserRouter(routes);
  redirectToLoginOnUnauthorized(router);
  setNavigator((path) => void router.navigate(path));
  return router;
}
