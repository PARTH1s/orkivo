import { Component, type ErrorInfo, type ReactNode } from 'react';
import { isRouteErrorResponse, useRouteError } from 'react-router';
import { Button } from './ui/button';
import { ErrorState } from './ui/states';

function CrashScreen({ error }: { error: unknown }) {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center">
      <ErrorState title="This page crashed" error={error} />
      <Button variant="secondary" onClick={() => window.location.reload()}>
        Reload the page
      </Button>
    </div>
  );
}

/** Shown by the router when a page throws while rendering. */
export function RouteErrorPage() {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) {
    return <ErrorState title="Page not found" />;
  }
  return <CrashScreen error={error} />;
}

/** Last line of defence for errors outside the router (e.g. in providers). */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  override state: { error: unknown } = { error: undefined };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('Unhandled UI error', error, info.componentStack);
  }

  override render() {
    return this.state.error !== undefined ? (
      <CrashScreen error={this.state.error} />
    ) : (
      this.props.children
    );
  }
}
