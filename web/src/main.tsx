import '@fontsource-variable/onest';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import { createAppRouter } from './app/router';
import { applyStoredPrivacy } from './lib/privacy';
import { applyStoredTheme } from './lib/theme';
import './styles/theme.css';

applyStoredPrivacy();
applyStoredTheme();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={createAppRouter()} />
  </StrictMode>,
);
