import { getDatabaseUrl } from '@orkivo/db';

export interface PasswordHashingConfig {
  /** KiB of memory per hash. */
  memoryCost: number;
  timeCost: number;
  parallelism: number;
}

export interface RateLimit {
  limit: number;
  windowSec: number;
}

export interface AppConfig {
  port: number;
  databaseUrl: string;
  redisUrl: string;
  /** Prefix for every Redis key this API writes. */
  redisKeyPrefix: string;
  auth: {
    jwtSecret: string;
    accessTokenTtlSec: number;
    refreshTokenTtlSec: number;
    /** How long a just-used refresh token is still accepted (parallel tabs). */
    refreshReuseGraceSec: number;
    cookieSecure: boolean;
    passwordHashing: PasswordHashingConfig;
  };
  rateLimits: {
    loginPerIp: RateLimit;
    loginPerEmail: RateLimit;
    registerPerIp: RateLimit;
  };
}

export const APP_CONFIG = Symbol('APP_CONFIG');

/** OWASP's recommended argon2id settings. */
export const DEFAULT_PASSWORD_HASHING: PasswordHashingConfig = {
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const port = Number(env.API_PORT ?? 3000);
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error(`API_PORT must be a positive integer, got "${env.API_PORT}"`);
  }
  if (!env.REDIS_URL) {
    throw new Error('REDIS_URL is not set. Copy .env.example to .env.');
  }
  const jwtSecret = env.JWT_SECRET ?? '';
  if (jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters. Copy .env.example to .env.');
  }
  return {
    port,
    databaseUrl: getDatabaseUrl(env),
    redisUrl: env.REDIS_URL,
    redisKeyPrefix: 'orkivo:',
    auth: {
      jwtSecret,
      accessTokenTtlSec: 15 * 60,
      refreshTokenTtlSec: 30 * 24 * 60 * 60,
      refreshReuseGraceSec: 10,
      cookieSecure: (env.COOKIE_SECURE ?? (env.NODE_ENV === 'production' ? 'true' : '')) === 'true',
      passwordHashing: DEFAULT_PASSWORD_HASHING,
    },
    rateLimits: {
      loginPerIp: { limit: 50, windowSec: 15 * 60 },
      loginPerEmail: { limit: 10, windowSec: 15 * 60 },
      registerPerIp: { limit: 10, windowSec: 60 * 60 },
    },
  };
}
