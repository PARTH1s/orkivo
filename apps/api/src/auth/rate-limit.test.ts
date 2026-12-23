import type { ApiErrorBody } from '@orkivo/shared';
import request from 'supertest';
import { createTestApp, type TestApp } from '../testing/test-app.js';

let t: TestApp;

beforeAll(async () => {
  t = await createTestApp({
    config: {
      rateLimits: {
        loginPerEmail: { limit: 3, windowSec: 60 },
        loginPerIp: { limit: 6, windowSec: 60 },
        registerPerIp: { limit: 2, windowSec: 60 },
      },
    },
  });
});

afterAll(async () => {
  await t.close();
});

const login = (email: string) =>
  request(t.server).post('/api/auth/login').send({ email, password: 'wrong password' });

describe('rate limits', () => {
  it('blocks an email after too many login attempts and says when to retry', async () => {
    for (let i = 0; i < 3; i++) await login('target@example.com').expect(401);

    const blocked = await login('target@example.com').expect(429);
    expect((blocked.body as ApiErrorBody).error.code).toBe('RATE_LIMITED');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(Number(blocked.headers['retry-after'])).toBeLessThanOrEqual(60);

    // Other emails are still allowed from this IP.
    await login('other@example.com').expect(401);
  });

  it('blocks an IP that tries many different emails', async () => {
    // The previous test used 5 of this IP's 6 attempts.
    await login('third@example.com').expect(401);
    await login('fourth@example.com').expect(429);
  });

  it('limits registrations per IP', async () => {
    const register = (email: string) =>
      request(t.server).post('/api/auth/register').send({ email, password: 'long enough pass' });
    await register('r1@example.com').expect(201);
    await register('r2@example.com').expect(201);
    await register('r3@example.com').expect(429);
  });
});
