import type { MeView } from '@magnetary/shared';
import { createBrowserRouter, redirect, useLoaderData, type DataRouter, type RouteObject } from 'react-router';
import { JoinPage } from './auth/JoinPage';
import { linkLoader } from './auth/links';
import { LoginPage } from './auth/LoginPage';
import { ResetPage } from './auth/ResetPage';
import { api, ApiError, setUnauthorizedHandler } from '../lib/api';
import { useT } from '../lib/i18n';
import { MeProvider } from '../lib/me';
import { setNavigator } from '../lib/platform';
import { ModulesProvider } from '../modules/context';
import { webModules } from '../modules';
import type { WebModule } from '../modules/types';
import { AppShell } from './AppShell';
import { messages } from './messages';
import { AppearancePage } from './settings/AppearancePage';
import { FamilyPage } from './settings/FamilyPage';
import { HomeSettingsPage } from './settings/HomeSettingsPage';
import { ProfilePage } from './settings/ProfilePage';
import { RegionPage } from './settings/RegionPage';
import { SettingsPage } from './settings/SettingsPage';
import { NotFoundPage } from './NotFoundPage';
import { RootError } from './RootError';
import { SessionError } from './SessionError';

/** Sends a visitor without a session to the login page and gives the layout who is logged in. Any other failure is reported to the layout. */
async function requireSession(): Promise<{ me: MeView } | { me: null }> {
  try {
    return { me: await api<MeView>('/api/auth/me') };
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) throw redirect('/login');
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
        { path: '/login', element: <LoginPage /> },
        { path: '/join/:token', element: <JoinPage />, loader: linkLoader, HydrateFallback: Loading },
        { path: '/reset/:token', element: <ResetPage />, loader: linkLoader, HydrateFallback: Loading },
        {
          element: <SessionGate modules={modules} />,
          loader: requireSession,
          HydrateFallback: Loading,
          children: [
            ...modules.flatMap((module) => module.routes),
            { path: '/settings', element: <SettingsPage /> },
            { path: '/settings/profile', element: <ProfilePage /> },
            { path: '/settings/appearance', element: <AppearancePage /> },
            { path: '/settings/region', element: <RegionPage /> },
            { path: '/settings/home', element: <HomeSettingsPage /> },
            { path: '/settings/family', element: <FamilyPage /> },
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
  const router = createBrowserRouter(routes);
  redirectToLoginOnUnauthorized(router);
  setNavigator((path) => void router.navigate(path));
  return router;
}
