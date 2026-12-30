import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from '@tanstack/react-router';
import { router } from './app/router';
import { ErrorBoundary } from './app/ErrorBoundary';
import { installAppUpdateHandling } from './app/appUpdate';
import { registerServiceWorker } from './app/registerServiceWorker';
import { captureSignupLink } from './features/auth/chosenPlan';
import { NoticeHost } from './components/NoticeHost';
import { installViewportSettle } from './lib/viewportSettle';
import { installGlobalErrorReporting } from './lib/errorReporting';
import { startPlanNumbers } from './services/planNumbersService';
import './index.css';
import { db } from './lib/db';
import { repos } from './services';

installGlobalErrorReporting();
installViewportSettle();
// Before the router starts: it redirects `/` and drops the query.
captureSignupLink();
installAppUpdateHandling(router);
registerServiceWorker();
startPlanNumbers();

// Vercel environment configured with Supabase credentials
// Dev/e2e handle for seeding the local store and inspecting sync state
if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__theranet = { db, repos };
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <RouterProvider router={router} />
      <NoticeHost />
    </ErrorBoundary>
  </StrictMode>
);
