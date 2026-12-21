import { healthy, type ServiceName } from '@orkivo/shared';

/** Keeps the process alive until it receives a shutdown signal. */
export function runService(service: ServiceName): void {
  const keepAlive = setInterval(() => {}, 60_000);
  const stop = () => {
    clearInterval(keepAlive);
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    console.log(`${service} stopped`);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  console.log(`${service} started`, healthy(service));
}
