import type { RouteObject } from 'react-router';
import { Link } from 'react-router';
import { GuestOnly, RequireAuth, RequireRole } from './auth/guards';
import { RouteErrorPage } from './components/error-boundary';
import { EmptyState } from './components/ui/states';
import { AppLayout } from './layout/app-layout';
import { AuthPage } from './pages/auth-page';
import { OverviewPage } from './pages/overview-page';
import { UsersPage } from './pages/users-page';

function NotFoundPage() {
  return (
    <EmptyState
      title="Page not found"
      action={
        <Link to="/" className="text-brand-600 hover:underline dark:text-brand-300">
          Go to the overview
        </Link>
      }
    />
  );
}

/** `extraPages` lets tests mount a page inside the real layout. */
export function buildRoutes(extraPages: RouteObject[] = []): RouteObject[] {
  return [
    {
      errorElement: <RouteErrorPage />,
      children: [
        {
          element: <GuestOnly />,
          children: [
            { path: '/login', element: <AuthPage mode="login" /> },
            { path: '/register', element: <AuthPage mode="register" /> },
          ],
        },
        {
          element: <RequireAuth />,
          children: [
            {
              element: <AppLayout />,
              children: [
                {
                  // Sits inside the layout, so a crashing page keeps the sidebar.
                  errorElement: <RouteErrorPage />,
                  children: [
                    { index: true, element: <OverviewPage /> },
                    {
                      path: '/users',
                      element: (
                        <RequireRole role="admin">
                          <UsersPage />
                        </RequireRole>
                      ),
                    },
                    ...extraPages,
                    { path: '*', element: <NotFoundPage /> },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  ];
}
