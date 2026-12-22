import { SERVICE_NAMES, type HealthResponse } from '@orkivo/shared';
import { useQuery } from '@tanstack/react-query';

async function fetchHealth(): Promise<HealthResponse> {
  const response = await fetch('/api/health/live');
  if (!response.ok) throw new Error(`Health check failed: ${response.status}`);
  return (await response.json()) as HealthResponse;
}

export function App() {
  const health = useQuery({ queryKey: ['health'], queryFn: fetchHealth });
  const status = health.isPending
    ? 'checking'
    : health.isError
      ? 'unreachable'
      : health.data.status;

  return (
    <main className="mx-auto max-w-xl p-8">
      <h1 className="text-2xl font-semibold">Orkivo</h1>
      <p className="mt-2 text-slate-600">API: {status}</p>
      <p className="mt-1 text-sm text-slate-500">Services: {SERVICE_NAMES.join(', ')}</p>
    </main>
  );
}
