export const SERVICE_NAMES = ['api', 'worker', 'scheduler'] as const;

export type ServiceName = (typeof SERVICE_NAMES)[number];

export interface HealthResponse {
  status: 'ok';
  service: ServiceName;
}

export function healthy(service: ServiceName): HealthResponse {
  return { status: 'ok', service };
}
