import { query, queryOne } from './query.js';
import { createTestDatabase, type TestDatabase } from './testing.js';
import { withTransaction } from './transaction.js';

let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase();
  await db.pool.query('CREATE TABLE events (name text NOT NULL)');
});

afterAll(async () => {
  await db.drop();
});

beforeEach(async () => {
  await db.pool.query('TRUNCATE events');
});

async function names(): Promise<string[]> {
  const rows = await query<{ name: string }>(db.pool, 'SELECT name FROM events ORDER BY name');
  return rows.map((row) => row.name);
}

describe('withTransaction', () => {
  it('commits and returns the result', async () => {
    const result = await withTransaction(db.pool, async (client) => {
      await client.query("INSERT INTO events VALUES ('a'), ('b')");
      return 'done';
    });
    expect(result).toBe('done');
    expect(await names()).toEqual(['a', 'b']);
  });

  it('rolls back everything and rethrows when the callback throws', async () => {
    const failure = new Error('boom');
    await expect(
      withTransaction(db.pool, async (client) => {
        await client.query("INSERT INTO events VALUES ('a')");
        throw failure;
      }),
    ).rejects.toBe(failure);
    expect(await names()).toEqual([]);
  });

  it('rolls back when a statement fails', async () => {
    await expect(
      withTransaction(db.pool, async (client) => {
        await client.query("INSERT INTO events VALUES ('a')");
        await client.query('INSERT INTO events VALUES (NULL)');
      }),
    ).rejects.toThrow('null value');
    expect(await names()).toEqual([]);
  });

  it('hides uncommitted rows from other connections', async () => {
    await withTransaction(db.pool, async (client) => {
      await client.query("INSERT INTO events VALUES ('a')");
      expect(await names()).toEqual([]);
    });
    expect(await names()).toEqual(['a']);
  });

  it('uses the requested isolation level', async () => {
    const level = await withTransaction(
      db.pool,
      (client) => queryOne<{ transaction_isolation: string }>(client, 'SHOW transaction_isolation'),
      { isolation: 'serializable' },
    );
    expect(level).toEqual({ transaction_isolation: 'serializable' });
  });

  it('returns the client to the pool, also after a failure', async () => {
    await withTransaction(db.pool, () => Promise.resolve());
    await withTransaction(db.pool, () => Promise.reject(new Error('x'))).catch(() => {});
    expect(db.pool.totalCount).toBe(db.pool.idleCount);
  });
});
