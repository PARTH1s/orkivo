import { hasRole, type Role } from '@orkivo/shared';
import { ShieldAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/states';
import { useAuth, useUser } from './auth-context';

export interface FromState {
  from?: string;
}

function FullPage({ children }: { children: ReactNode }) {
  return <div className="flex min-h-screen items-center justify-center">{children}</div>;
}

/** Renders child routes only for a logged-in user; others go to /login and come back after. */
export function RequireAuth() {
  const { state, retry } = useAuth();
  const location = useLocation();

  if (state.status === 'loading') {
    return (
      <FullPage>
        <LoadingState label="Restoring your session…" />
      </FullPage>
    );
  }
  if (state.status === 'error') {
    return (
      <FullPage>
        <ErrorState title="Cannot reach Orkivo" error={state.error} onRetry={retry} />
      </FullPage>
    );
  }
  if (state.status === 'anonymous') {
    const from = location.pathname + location.search;
    return <Navigate to="/login" replace state={{ from } satisfies FromState} />;
  }
  return <Outlet />;
}

/** For /login and /register: a logged-in user is sent on to the app. */
export function GuestOnly() {
  const { state } = useAuth();
  const location = useLocation();
  if (state.status === 'loading') {
    return (
      <FullPage>
        <LoadingState />
      </FullPage>
    );
  }
  if (state.status === 'authenticated') {
    return <Navigate to={(location.state as FromState | null)?.from ?? '/'} replace />;
  }
  return <Outlet />;
}

/** True when the user has at least this role. For hiding buttons; the API decides. */
export function useCan(role: Role): boolean {
  return hasRole(useUser().role, role);
}

/** Hides a page from users below `role`. The API refuses them anyway. */
export function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  if (!useCan(role)) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="You do not have access to this page"
        description={`It needs the ${role} role. Ask an admin if you need it.`}
      />
    );
  }
  return children;
}
