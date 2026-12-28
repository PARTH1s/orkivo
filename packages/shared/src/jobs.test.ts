import { createJobSchema, JOB_TYPES, listJobsQuerySchema } from './jobs.js';

describe('createJobSchema', () => {
  it('knows every job type', () => {
    expect(JOB_TYPES).toEqual(['demo.sleep', 'demo.flaky', 'http.request']);
  });

  it('fills in defaults', () => {
    expect(createJobSchema.parse({ type: 'demo.sleep', payload: { ms: 1 } })).toEqual({
      type: 'demo.sleep',
      payload: { ms: 1 },
      queue: 'default',
      priority: 0,
      maxAttempts: 3,
      timeoutMs: 60_000,
    });
  });

  it('checks the payload against the schema of its own type', () => {
    expect(
      createJobSchema.safeParse({ type: 'demo.sleep', payload: { failTimes: 1 } }).success,
    ).toBe(false);
  });
});

describe('listJobsQuerySchema', () => {
  it('splits a comma separated status list and coerces the limit', () => {
    expect(listJobsQuerySchema.parse({ status: 'queued,dead', limit: '10' })).toEqual({
      status: ['queued', 'dead'],
      limit: 10,
    });
  });
});
