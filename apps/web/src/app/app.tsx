import type { Session } from '@hub/contracts';
import { canManageTeam } from '@hub/contracts';
import { AnalyticsPage } from '../pages/analytics';
import { createBrowserRouter, Link, Navigate, RouterProvider } from 'react-router';
import { useMemo } from 'react';
import { Alert, Spinner } from '../components/ui';
import { errorText } from '../lib/api';
import { useAuthConfig, useSession } from '../lib/queries';
import { AuditPage } from '../pages/audit';
import { HomePage } from '../pages/home';
import { LeavePage } from '../pages/leave';
import { SearchPage } from '../pages/search';
import { SettingsPage } from '../pages/settings';
import { SignInPage } from '../pages/sign-in';
import { TeamPage } from '../pages/team';
import { TicketsPage } from '../pages/tickets';
import { Shell } from './shell';

function NotFound() {
  return (
    <div className="glass mx-auto mt-16 max-w-md p-8 text-center">
      <h1 className="text-xl font-semibold">Page not found</h1>
      <Link to="/" className="mt-3 inline-block text-sm text-accent hover:underline">
        Go home
      </Link>
    </div>
  );
}

function Routes({ session }: { session: Session }) {
  const manager = canManageTeam(session.user.role);
  const router = useMemo(
    () =>
      createBrowserRouter([
        {
          element: <Shell session={session} />,
          children: [
            { index: true, element: <HomePage session={session} /> },
            { path: 'tickets', element: <TicketsPage session={session} /> },
            { path: 'team', element: <TeamPage session={session} /> },
            { path: 'leave', element: <LeavePage session={session} /> },
            { path: 'search', element: <SearchPage /> },
            { path: 'analytics', element: <AnalyticsPage /> },
            {
              path: 'settings',
              element: manager ? <SettingsPage session={session} /> : <Navigate to="/" replace />,
            },
            { path: 'audit', element: manager ? <AuditPage /> : <Navigate to="/" replace /> },
            { path: '*', element: <NotFound /> },
          ],
        },
      ]),
    [session, manager],
  );
  return <RouterProvider router={router} />;
}

export function App() {
  const config = useAuthConfig();
  const session = useSession();
  if (config.isPending || session.isPending)
    return (
      <div className="grid min-h-dvh place-items-center">
        <div className="aurora" aria-hidden />
        <Spinner label="Opening the Hub" />
      </div>
    );
  if (config.isError || session.isError)
    return (
      <div className="grid min-h-dvh place-items-center p-6">
        <div className="aurora" aria-hidden />
        <div className="max-w-md">
          <Alert>
            {errorText(config.error ?? session.error, 'The Hub could not start. Reload the page.')}
          </Alert>
        </div>
      </div>
    );
  if (!session.data) return <SignInPage config={config.data} />;
  return <Routes session={session.data} />;
}
