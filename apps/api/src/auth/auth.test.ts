import { query, queryOne, type Pool } from '@orkivo/db';
import type { ApiErrorBody, AuthResponse } from '@orkivo/shared';
import { SignJWT } from 'jose';
import request from 'supertest';
import { PG_POOL } from '../database/database.module.js';
import { cookieFrom, createTestApp, type TestApp } from '../testing/test-app.js';
import { REFRESH_COOKIE } from './auth.controller.js';

let t: TestApp;
let counter = 0;
const PASSWORD = 'correct horse battery';
const nextEmail = () => `user${++counter}@example.com`;

beforeAll(async () => {
  // Many accounts come from one IP here; rate limits have their own test file.
  t = await createTestApp({
    config: { rateLimits: { registerPerIp: { limit: 1000, windowSec: 60 } } },
  });
});

afterAll(async () => {
  await t.close();
});

async function register(email = nextEmail()) {
  const response = await request(t.server)
    .post('/api/auth/register')
    .send({ email, password: PASSWORD })
    .expect(201);
  const body = response.body as AuthResponse;
  return { ...body, refresh: cookieFrom(response.headers, REFRESH_COOKIE)! };
}

const refresh = (token: string) =>
  request(t.server).post('/api/auth/refresh').set('Cookie', `${REFRESH_COOKIE}=${token}`);

const me = (accessToken: string) =>
  request(t.server).get('/api/auth/me').set('Authorization', `Bearer ${accessToken}`);

const errorCode = (body: unknown) => (body as ApiErrorBody).error.code;

describe('register', () => {
  it('creates a viewer, returns an access token and sets the refresh cookie', async () => {
    const response = await request(t.server)
      .post('/api/auth/register')
      .send({ email: 'New.User@Example.com', password: PASSWORD })
      .expect(201);

    const body = response.body as AuthResponse;
    expect(body.user).toMatchObject({ email: 'new.user@example.com', role: 'viewer' });
    expect(body.user.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(body.expiresIn).toBe(900);
    const cookie = (response.headers['set-cookie'] as unknown as string[])[0]!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\/api\/auth/);
  });

  it('stores an argon2id hash, never the password or the refresh token', async () => {
    const { user, refresh: token } = await register();
    const row = await queryOne<{ password_hash: string }>(
      t.db.pool,
      'SELECT password_hash FROM users WHERE id = $1',
      [user.id],
    );
    expect(row.password_hash).toMatch(/^\$argon2id\$/);
    const tokens = await query<{ token_hash: string }>(
      t.db.pool,
      'SELECT token_hash FROM refresh_tokens WHERE user_id = $1',
      [user.id],
    );
    expect(tokens).toHaveLength(1);
    expect(tokens[0]!.token_hash).not.toContain(token);
  });

  it('ignores a role sent by the client', async () => {
    const response = await request(t.server)
      .post('/api/auth/register')
      .send({ email: nextEmail(), password: PASSWORD, role: 'admin' })
      .expect(201);
    expect((response.body as AuthResponse).user.role).toBe('viewer');
  });

  it('refuses an email that is taken, in any letter case', async () => {
    const email = nextEmail();
    await register(email);
    const response = await request(t.server)
      .post('/api/auth/register')
      .send({ email: email.toUpperCase(), password: PASSWORD })
      .expect(409);
    expect(errorCode(response.body)).toBe('CONFLICT');
  });

  it('answers invalid input with the details of each problem', async () => {
    const response = await request(t.server)
      .post('/api/auth/register')
      .send({ email: 'nope', password: 'short' })
      .expect(400);
    const { error } = response.body as ApiErrorBody;
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.details?.map((issue) => issue.path).sort()).toEqual(['email', 'password']);
  });
});

describe('login', () => {
  it('logs in with the right password', async () => {
    const email = nextEmail();
    await register(email);
    const response = await request(t.server)
      .post('/api/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    expect((response.body as AuthResponse).user.email).toBe(email);
    expect(cookieFrom(response.headers, REFRESH_COOKIE)).toBeTruthy();
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const email = nextEmail();
    await register(email);
    const wrongPassword = await request(t.server)
      .post('/api/auth/login')
      .send({ email, password: 'wrong password!' })
      .expect(401);
    const unknownEmail = await request(t.server)
      .post('/api/auth/login')
      .send({ email: nextEmail(), password: 'wrong password!' })
      .expect(401);
    expect(wrongPassword.body).toEqual(unknownEmail.body);
    expect(errorCode(wrongPassword.body)).toBe('INVALID_CREDENTIALS');
  });
});

describe('access token', () => {
  it('gives access to /me', async () => {
    const { accessToken, user } = await register();
    const response = await me(accessToken).expect(200);
    expect(response.body).toEqual(user);
  });

  it.each([
    ['no token', undefined],
    ['a malformed token', 'Bearer not-a-jwt'],
    ['a different scheme', 'Basic abc'],
  ])('refuses %s', async (_case, header) => {
    const call = request(t.server).get('/api/auth/me');
    const response = await (header ? call.set('Authorization', header) : call).expect(401);
    expect(errorCode(response.body)).toBe('UNAUTHORIZED');
  });

  async function signWith(secret: string, expiresAt: number, subject: string) {
    return new SignJWT({ role: 'admin' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(subject)
      .setIssuer('orkivo')
      .setAudience('orkivo-api')
      .setExpirationTime(expiresAt)
      .sign(new TextEncoder().encode(secret));
  }

  it('refuses an expired token', async () => {
    const { user } = await register();
    const expired = await signWith(
      t.config.auth.jwtSecret,
      Math.floor(Date.now() / 1000) - 60,
      user.id,
    );
    await me(expired).expect(401);
  });

  it('refuses a token signed with another secret', async () => {
    const { user } = await register();
    const forged = await signWith('x'.repeat(32), Math.floor(Date.now() / 1000) + 600, user.id);
    await me(forged).expect(401);
  });
});

describe('refresh', () => {
  it('returns a new access token and rotates the refresh token', async () => {
    const session = await register();
    const response = await refresh(session.refresh).expect(200);
    const next = cookieFrom(response.headers, REFRESH_COOKIE);
    expect(next).toBeTruthy();
    expect(next).not.toBe(session.refresh);
    await me((response.body as AuthResponse).accessToken).expect(200);
    await refresh(next!).expect(200);
  });

  it('revokes the whole family when a used token comes back later', async () => {
    const session = await register();
    const next = cookieFrom((await refresh(session.refresh).expect(200)).headers, REFRESH_COOKIE)!;
    // Move the use out of the grace window, as if the old token was replayed later.
    await t.db.pool.query(
      "UPDATE refresh_tokens SET used_at = now() - interval '1 minute' WHERE used_at IS NOT NULL",
    );

    const reuse = await refresh(session.refresh).expect(401);
    expect(errorCode(reuse.body)).toBe('UNAUTHORIZED');
    expect(cookieFrom(reuse.headers, REFRESH_COOKIE)).toBe('');
    // The token the legitimate user (or the thief) got is now dead too.
    await refresh(next).expect(401);
  });

  it('lets several tabs refresh with the same token at the same time', async () => {
    const session = await register();
    // Open enough connections first: otherwise new connections are still being
    // set up while the first refresh finishes, and the requests never overlap.
    const pool = t.app.get<Pool>(PG_POOL);
    await Promise.all(Array.from({ length: 10 }, () => pool.query('SELECT pg_sleep(0.05)')));
    const responses = await Promise.all(Array.from({ length: 10 }, () => refresh(session.refresh)));

    expect(responses.every((response) => response.status === 200)).toBe(true);
    const newCookies = responses
      .map((response) => cookieFrom(response.headers, REFRESH_COOKIE))
      .filter(Boolean);
    // Exactly one request rotates; the others keep the cookie it sets.
    expect(newCookies).toHaveLength(1);
    await refresh(newCookies[0]!).expect(200);
    const { count } = await queryOne<{ count: number }>(
      t.db.pool,
      'SELECT count(*)::int AS count FROM refresh_tokens WHERE user_id = $1',
      [session.user.id],
    );
    expect(count).toBe(3);
  });

  it('refuses an expired refresh token', async () => {
    const session = await register();
    await t.db.pool.query(
      "UPDATE refresh_tokens SET expires_at = now() - interval '1 second' WHERE user_id = $1",
      [session.user.id],
    );
    await refresh(session.refresh).expect(401);
  });

  it('refuses an unknown or missing token', async () => {
    await refresh('made-up-token').expect(401);
    await request(t.server).post('/api/auth/refresh').expect(401);
  });

  it('puts the current role from the database into the new access token', async () => {
    const session = await register();
    await t.db.pool.query("UPDATE users SET role = 'operator' WHERE id = $1", [session.user.id]);
    const response = await refresh(session.refresh).expect(200);
    expect((response.body as AuthResponse).user.role).toBe('operator');
  });
});

describe('logout', () => {
  it('revokes the session and clears the cookie', async () => {
    const session = await register();
    const response = await request(t.server)
      .post('/api/auth/logout')
      .set('Cookie', `${REFRESH_COOKIE}=${session.refresh}`)
      .expect(204);
    expect(cookieFrom(response.headers, REFRESH_COOKIE)).toBe('');
    await refresh(session.refresh).expect(401);
  });

  it('works without a cookie', async () => {
    await request(t.server).post('/api/auth/logout').expect(204);
  });

  it("leaves the user's other sessions alone", async () => {
    const email = nextEmail();
    const first = await register(email);
    const second = await request(t.server)
      .post('/api/auth/login')
      .send({ email, password: PASSWORD });
    await request(t.server)
      .post('/api/auth/logout')
      .set('Cookie', `${REFRESH_COOKIE}=${first.refresh}`)
      .expect(204);
    await refresh(cookieFrom(second.headers, REFRESH_COOKIE)!).expect(200);
  });
});

describe('error format', () => {
  it('answers an unknown route as NOT_FOUND', async () => {
    const response = await request(t.server).get('/api/nothing-here').expect(404);
    expect(errorCode(response.body)).toBe('NOT_FOUND');
  });

  it('answers malformed JSON as VALIDATION_FAILED', async () => {
    const response = await request(t.server)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email":')
      .expect(400);
    expect(errorCode(response.body)).toBe('VALIDATION_FAILED');
  });
});
