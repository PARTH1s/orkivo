import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import type { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { migrate } from '@orkivo/db';
import { createTestDatabase, type TestDatabase } from '@orkivo/db/testing';
import { AppModule } from '../app.module.js';
import { APP_CONFIG, loadConfig, type AppConfig } from '../config/config.js';
import { configureApp } from '../configure-app.js';
import { REDIS, type Redis } from '../redis/redis.module.js';

export interface TestApp {
  app: INestApplication<Server>;
  server: Server;
  db: TestDatabase;
  config: AppConfig;
  close(): Promise<void>;
}

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

/**
 * Starts the whole API against a fresh, migrated database and real Redis.
 * Password hashing is made cheap so tests stay fast; Redis keys get a unique
 * prefix so test files running in parallel do not share rate limit counters.
 */
export async function createTestApp(
  options: { config?: DeepPartial<AppConfig>; controllers?: Type[] } = {},
): Promise<TestApp> {
  const db = await createTestDatabase();
  await migrate(db.pool);

  const base = loadConfig();
  const config: AppConfig = merge(base, {
    databaseUrl: db.url,
    redisKeyPrefix: `orkivo-test-${randomBytes(4).toString('hex')}:`,
    auth: { passwordHashing: { memoryCost: 1024, timeCost: 1, parallelism: 1 } },
    ...options.config,
  });

  const module = await Test.createTestingModule({
    imports: [AppModule],
    controllers: options.controllers ?? [],
  })
    .overrideProvider(APP_CONFIG)
    .useValue(config)
    .compile();
  const app = module.createNestApplication<INestApplication<Server>>({ logger: false });
  configureApp(app);
  await app.init();
  await waitForRedis(app.get<Redis>(REDIS));

  return {
    app,
    server: app.getHttpServer(),
    db,
    config,
    async close() {
      await app.close();
      await db.drop();
    },
  };
}

/** Redis connects in the background; tests that use it must not start before it is up. */
async function waitForRedis(redis: Redis): Promise<void> {
  for (let i = 0; i < 50 && !redis.isReady; i++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  if (!redis.isReady) throw new Error('Redis is not reachable; run docker compose up -d');
}

function merge<T>(base: T, patch: DeepPartial<T>): T {
  const result = { ...base } as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    const current = result[key];
    result[key] =
      value && typeof value === 'object' && current && typeof current === 'object'
        ? merge(current, value)
        : value;
  }
  return result as T;
}

/** Reads a cookie value from a response's Set-Cookie header. */
export function cookieFrom(headers: Record<string, unknown>, name: string): string | undefined {
  const setCookie = headers['set-cookie'] as string[] | undefined;
  const cookie = setCookie?.find((value) => value.startsWith(`${name}=`));
  return cookie?.slice(name.length + 1).split(';')[0];
}

let userCounter = 0;

/** Registers a user, gives them a role and returns an access token for them. */
export async function loginAs(t: TestApp, role: 'viewer' | 'operator' | 'admin') {
  const email = `${role}-${++userCounter}-${randomBytes(3).toString('hex')}@example.com`;
  const password = 'long enough pass';
  const { default: request } = await import('supertest');
  await request(t.server).post('/api/auth/register').send({ email, password }).expect(201);
  await t.db.pool.query('UPDATE users SET role = $2 WHERE email = $1', [email, role]);
  const response = await request(t.server)
    .post('/api/auth/login')
    .send({ email, password })
    .expect(200);
  const body = response.body as { accessToken: string; user: { id: string } };
  return { token: body.accessToken, userId: body.user.id };
}
