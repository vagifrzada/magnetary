import '@fontsource-variable/onest';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import { createAppRouter } from './app/router';
import { preloadPages } from './lib/page';
import { initPlatform, showWindow } from './lib/platform';
import { applyStoredPrivacy } from './lib/privacy';
import { applyStoredTheme } from './lib/theme';
import { registerServiceWorker } from './offline/serviceWorker';
import './styles/theme.css';

applyStoredPrivacy();
applyStoredTheme();

// The desktop app reads its kept token first, so the first request already carries it. The window is shown once the
// page has drawn (two frames), never before, so it never flashes the wrong color.
void initPlatform().finally(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <RouterProvider router={createAppRouter()} />
    </StrictMode>,
  );
  requestAnimationFrame(() => requestAnimationFrame(() => void showWindow()));
  void preloadPages();
  registerServiceWorker();
});
