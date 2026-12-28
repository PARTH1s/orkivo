import { query, queryOne, type Pool } from '@orkivo/db';
import { JOB_AVAILABLE_CHANNEL, type ApiErrorBody, type Job, type Page } from '@orkivo/shared';
import request from 'supertest';
import { PG_POOL } from '../database/database.module.js';
import { REDIS, type Redis } from '../redis/redis.module.js';
import { createTestApp, loginAs, type TestApp } from '../testing/test-app.js';

let t: TestApp;
let operator: { token: string; userId: string };
let viewer: { token: string; userId: string };

beforeAll(async () => {
  t = await createTestApp({
    config: { rateLimits: { registerPerIp: { limit: 1000, windowSec: 60 } } },
  });
  operator = await loginAs(t, 'operator');
  viewer = await loginAs(t, 'viewer');
});

afterAll(async () => {
  await t.close();
});

const sleepJob = { type: 'demo.sleep', payload: { ms: 10 } };

const create = (body: unknown, options: { token?: string; key?: string } = {}) => {
  const call = request(t.server)
    .post('/api/jobs')
    .set('Authorization', `Bearer ${options.token ?? operator.token}`);
  return (options.key ? call.set('Idempotency-Key', options.key) : call).send(body as object);
};

const get = (path: string, token = viewer.token) =>
  request(t.server).get(path).set('Authorization', `Bearer ${token}`);

const countJobs = async () =>
  (await queryOne<{ n: number }>(t.db.pool, 'SELECT count(*)::int AS n FROM jobs')).n;

const errorOf = (body: unknown) => (body as ApiErrorBody).error;

describe('POST /api/jobs', () => {
  it('creates a queued job with defaults', async () => {
    const response = await create(sleepJob).expect(201);
    const job = response.body as Job;
    expect(job).toMatchObject({
      queue: 'default',
      type: 'demo.sleep',
      payload: { ms: 10 },
      status: 'queued',
      priority: 0,
      attempt: 0,
      maxAttempts: 3,
      timeoutMs: 60_000,
      createdBy: operator.userId,
      finishedAt: null,
    });
    expect(Date.parse(job.runAt)).toBeLessThanOrEqual(Date.now() + 1000);
    expect(response.headers['idempotency-replayed']).toBeUndefined();
  });

  it('applies payload defaults of the job type', async () => {
    const response = await create({
      type: 'http.request',
      payload: { url: 'https://example.com/hook' },
    }).expect(201);
    expect((response.body as Job).payload).toEqual({
      url: 'https://example.com/hook',
      method: 'GET',
      headers: {},
    });
  });

  it('stores a delayed run time', async () => {
    const runAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const job = (await create({ ...sleepJob, runAt, priority: 5 }).expect(201)).body as Job;
    expect(job.runAt).toBe(runAt);
    expect(job.priority).toBe(5);
  });

  it.each([
    ['an unknown type', { type: 'nope', payload: {} }, 'type'],
    ['a bad payload', { type: 'demo.sleep', payload: { ms: -1 } }, 'payload.ms'],
    ['a missing payload', { type: 'demo.sleep' }, 'payload'],
    [
      'a non-http url',
      { type: 'http.request', payload: { url: 'file:///etc/passwd' } },
      'payload.url',
    ],
    ['priority out of range', { ...sleepJob, priority: 101 }, 'priority'],
    ['too many attempts', { ...sleepJob, maxAttempts: 26 }, 'maxAttempts'],
    ['a short timeout', { ...sleepJob, timeoutMs: 10 }, 'timeoutMs'],
    ['a run time without zone', { ...sleepJob, runAt: '2030-01-01T00:00:00' }, 'runAt'],
    ['a run time years ahead', { ...sleepJob, runAt: '2099-01-01T00:00:00Z' }, 'runAt'],
    ['an unknown queue', { ...sleepJob, queue: 'missing' }, 'queue'],
  ])('rejects %s', async (_case, body, path) => {
    const response = await create(body).expect(400);
    const error = errorOf(response.body);
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.details?.map((detail) => detail.path)).toContain(path);
  });

  it('rejects a payload over 64 KB', async () => {
    const response = await create({
      type: 'http.request',
      payload: { url: 'https://example.com', method: 'POST', body: 'x'.repeat(64 * 1024) },
    }).expect(400);
    expect(errorOf(response.body).details?.[0]?.path).toBe('payload');
  });

  it('does not let a viewer create jobs', async () => {
    await create(sleepJob, { token: viewer.token }).expect(403);
  });
});

describe('Idempotency-Key', () => {
  const key = () => `key-${Math.random().toString(36).slice(2)}`;

  it('returns the same job for a repeated request, marked as replayed', async () => {
    const k = key();
    const first = (await create(sleepJob, { key: k }).expect(201)).body as Job;
    const before = await countJobs();

    const again = await create(sleepJob, { key: k }).expect(201);
    expect((again.body as Job).id).toBe(first.id);
    expect(again.headers['idempotency-replayed']).toBe('true');
    expect(await countJobs()).toBe(before);
  });

  it('treats the same body with keys in another order as the same request', async () => {
    const k = key();
    const first = (
      await create({ type: 'demo.flaky', payload: { failTimes: 1, ms: 5 } }, { key: k })
    ).body as Job;
    const again = await create(
      { payload: { ms: 5, failTimes: 1 }, type: 'demo.flaky' },
      { key: k },
    ).expect(201);
    expect((again.body as Job).id).toBe(first.id);
  });

  it('refuses the same key with a different body', async () => {
    const k = key();
    await create(sleepJob, { key: k }).expect(201);
    const response = await create({ type: 'demo.sleep', payload: { ms: 99 } }, { key: k }).expect(
      422,
    );
    expect(errorOf(response.body).code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('keeps keys separate per user', async () => {
    const k = key();
    const other = await loginAs(t, 'operator');
    const mine = (await create(sleepJob, { key: k }).expect(201)).body as Job;
    const theirs = (await create(sleepJob, { key: k, token: other.token }).expect(201)).body as Job;
    expect(theirs.id).not.toBe(mine.id);
  });

  it('makes a new job once the key has expired', async () => {
    const k = key();
    const first = (await create(sleepJob, { key: k }).expect(201)).body as Job;
    await t.db.pool.query(
      "UPDATE idempotency_keys SET expires_at = now() - interval '1 second' WHERE key = $1",
      [k],
    );
    const second = await create({ type: 'demo.sleep', payload: { ms: 1 } }, { key: k }).expect(201);
    expect((second.body as Job).id).not.toBe(first.id);
    expect(second.headers['idempotency-replayed']).toBeUndefined();
  });

  it('does not use up the key when the request fails', async () => {
    const k = key();
    await create({ ...sleepJob, queue: 'missing' }, { key: k }).expect(400);
    await create(sleepJob, { key: k }).expect(201);
  });

  it.each([
    ['too long', 'x'.repeat(256)],
    ['with a space', 'has space'],
  ])('rejects a key that is %s', async (_case, k) => {
    await create(sleepJob, { key: k }).expect(400);
  });

  it('creates exactly one job from 50 parallel requests with the same key', async () => {
    // Open every connection first, so the requests really run at the same time
    // instead of queueing behind connection setup.
    const pool = t.app.get<Pool>(PG_POOL);
    await Promise.all(Array.from({ length: 10 }, () => pool.query('SELECT pg_sleep(0.05)')));
    const k = key();
    const before = await countJobs();

    const responses = await Promise.all(
      Array.from({ length: 50 }, () => create(sleepJob, { key: k })),
    );

    expect(new Set(responses.map((response) => response.status))).toEqual(new Set([201]));
    expect(new Set(responses.map((response) => (response.body as Job).id)).size).toBe(1);
    expect(responses.filter((response) => !response.headers['idempotency-replayed'])).toHaveLength(
      1,
    );
    expect(await countJobs()).toBe(before + 1);
  });
});

describe('GET /api/jobs/:id', () => {
  it('returns the job to a viewer', async () => {
    const job = (await create(sleepJob).expect(201)).body as Job;
    expect((await get(`/api/jobs/${job.id}`).expect(200)).body).toEqual(job);
  });

  it('answers 404 for a missing job and 400 for a bad id', async () => {
    await get('/api/jobs/00000000-0000-4000-8000-000000000000').expect(404);
    await get('/api/jobs/nope').expect(400);
  });

  it('needs a login', async () => {
    await request(t.server).get('/api/jobs').expect(401);
  });
});

describe('GET /api/jobs', () => {
  let ids: string[];

  beforeAll(async () => {
    // 30 jobs in one statement share one created_at: only the id tells them apart.
    const rows = await query<{ id: string }>(
      t.db.pool,
      `INSERT INTO jobs (queue_id, type, payload, created_by, status)
       SELECT (SELECT id FROM queues WHERE name = 'default'), 'demo.list', '{}', $1, 'queued'
       FROM generate_series(1, 30)
       RETURNING id`,
      [operator.userId],
    );
    ids = rows.map((row) => row.id);
  });

  async function readAll(path: string, limit: number) {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const url = `${path}&limit=${limit}${cursor ? `&cursor=${cursor}` : ''}`;
      const page = (await get(url).expect(200)).body as Page<Job>;
      seen.push(...page.items.map((job) => job.id));
      cursor = page.nextCursor;
    } while (cursor);
    return seen;
  }

  it('pages through jobs that share a timestamp without repeating or skipping any', async () => {
    const seen = await readAll('/api/jobs?type=demo.list', 7);
    expect(seen).toHaveLength(30);
    expect(new Set(seen)).toEqual(new Set(ids));
  });

  it('lists newest first and ends with a null cursor', async () => {
    const page = (await get('/api/jobs?limit=100').expect(200)).body as Page<Job>;
    const times = page.items.map((job) => Date.parse(job.createdAt));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    expect(page.nextCursor).toBeNull();
  });

  it('filters by status, queue and type', async () => {
    await t.db.pool.query(
      "UPDATE jobs SET status = 'cancelled', finished_at = now() WHERE id = ANY($1)",
      [ids.slice(0, 3)],
    );
    const cancelled = (await get('/api/jobs?status=cancelled&type=demo.list').expect(200))
      .body as Page<Job>;
    expect(cancelled.items.map((job) => job.id).sort()).toEqual(ids.slice(0, 3).sort());

    const both = (
      await get('/api/jobs?status=queued,cancelled&type=demo.list&limit=100').expect(200)
    ).body as Page<Job>;
    expect(both.items).toHaveLength(30);

    const otherQueue = (await get('/api/jobs?queue=missing').expect(200)).body as Page<Job>;
    expect(otherQueue.items).toEqual([]);
  });

  it.each([
    ['a bad status', '?status=nope'],
    ['a limit over 100', '?limit=101'],
    ['a garbage cursor', '?cursor=abc'],
  ])('rejects %s', async (_case, qs) => {
    await get(`/api/jobs${qs}`).expect(400);
  });
});

describe('job.available signal', () => {
  let subscriber: Redis;
  let messages: { message: string; visible: boolean }[];

  beforeAll(async () => {
    subscriber = t.app.get<Redis>(REDIS).duplicate();
    await subscriber.connect();
    messages = [];
    await subscriber.subscribe(`${t.config.redisKeyPrefix}${JOB_AVAILABLE_CHANNEL}`, (message) => {
      // Check right away that the job is already committed and visible.
      void t.db.pool
        .query("SELECT 1 FROM jobs WHERE type = 'demo.sleep' AND payload->>'ms' = '4242'")
        .then((result) => messages.push({ message, visible: result.rowCount === 1 }));
    });
  });

  afterAll(() => {
    subscriber.destroy();
  });

  const settle = () => new Promise((resolve) => setTimeout(resolve, 200));

  it('is published after commit for a job that can run now', async () => {
    await create({ type: 'demo.sleep', payload: { ms: 4242 } }).expect(201);
    await settle();
    expect(messages).toEqual([{ message: JSON.stringify({ queue: 'default' }), visible: true }]);
  });

  it('is not published for a delayed job, a replay or a failed request', async () => {
    messages.length = 0;
    const runAt = new Date(Date.now() + 60_000).toISOString();
    await create({ ...sleepJob, runAt }).expect(201);
    const k = `signal-${Date.now()}`;
    await create({ ...sleepJob, runAt }, { key: k }).expect(201);
    await create({ ...sleepJob, runAt }, { key: k }).expect(201);
    await create({ ...sleepJob, queue: 'missing' }).expect(400);
    await settle();
    expect(messages).toEqual([]);
  });
});
