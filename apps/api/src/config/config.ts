import { getDatabaseUrl } from '@orkivo/db';

export interface AppConfig {
  port: number;
  databaseUrl: string;
  redisUrl: string;
}

export const APP_CONFIG = Symbol('APP_CONFIG');

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const port = Number(env.API_PORT ?? 3000);
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error(`API_PORT must be a positive integer, got "${env.API_PORT}"`);
  }
  if (!env.REDIS_URL) {
    throw new Error('REDIS_URL is not set. Copy .env.example to .env.');
  }
  return { port, databaseUrl: getDatabaseUrl(env), redisUrl: env.REDIS_URL };
}
