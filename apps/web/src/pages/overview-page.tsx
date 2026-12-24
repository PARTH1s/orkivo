import type { ReadinessResponse } from '@orkivo/shared';
import { useQuery } from '@tanstack/react-query';
import { useUser } from '../auth/auth-context';
import { Badge } from '../components/ui/badge';
import { Card } from '../components/ui/card';
import { ErrorState, LoadingState } from '../components/ui/states';
import { PageHeader } from '../layout/app-layout';

/** Readiness answers 503 with a body when a dependency is down, so read both. */
async function fetchReadiness(): Promise<ReadinessResponse> {
  const response = await fetch('/api/health/ready');
  if (response.status !== 200 && response.status !== 503) {
    throw new Error(`Health check failed (${response.status})`);
  }
  return (await response.json()) as ReadinessResponse;
}

export function OverviewPage() {
  const user = useUser();
  const health = useQuery({
    queryKey: ['health', 'ready'],
    queryFn: fetchReadiness,
    refetchInterval: 10_000,
  });

  return (
    <>
      <PageHeader title="Overview" description={`Signed in as ${user.email}`} />
      <Card className="max-w-md">
        <h2 className="border-b border-slate-200 px-5 py-3 font-medium dark:border-slate-800">
          System status
        </h2>
        {health.isPending ? (
          <LoadingState />
        ) : health.isError ? (
          <ErrorState error={health.error} onRetry={() => void health.refetch()} />
        ) : (
          <dl className="divide-y divide-slate-200 dark:divide-slate-800">
            {Object.entries(health.data.checks).map(([name, status]) => (
              <div key={name} className="flex items-center justify-between px-5 py-3">
                <dt className="capitalize">{name}</dt>
                <dd>
                  <Badge tone={status === 'up' ? 'success' : 'danger'}>{status}</Badge>
                </dd>
              </div>
            ))}
          </dl>
        )}
      </Card>
    </>
  );
}
