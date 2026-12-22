import { createTestDatabase, type TestDatabase } from './testing.js';
import { query, queryMaybeOne, queryOne } from './query.js';

let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase();
  await db.pool.query('CREATE TABLE items (id int PRIMARY KEY, name text NOT NULL)');
  await db.pool.query("INSERT INTO items VALUES (1, 'a'), (2, 'b')");
});

afterAll(async () => {
  await db.drop();
});

describe('query', () => {
  it('passes values as parameters, not as SQL', async () => {
    const hostile = "a' OR '1'='1";
    expect(await query(db.pool, 'SELECT id FROM items WHERE name = $1', [hostile])).toEqual([]);
  });
});

describe('queryOne', () => {
  it('returns the row', async () => {
    const row = await queryOne<{ name: string }>(
      db.pool,
      'SELECT name FROM items WHERE id = $1',
      [1],
    );
    expect(row.name).toBe('a');
  });

  it.each([
    ['no rows', 'SELECT * FROM items WHERE id = 99', 'got 0'],
    ['several rows', 'SELECT * FROM items', 'got 2'],
  ])('throws on %s', async (_case, sql, message) => {
    await expect(queryOne(db.pool, sql)).rejects.toThrow(message);
  });
});

describe('queryMaybeOne', () => {
  it('returns null when there is no row', async () => {
    expect(await queryMaybeOne(db.pool, 'SELECT * FROM items WHERE id = 99')).toBeNull();
  });

  it('throws on several rows', async () => {
    await expect(queryMaybeOne(db.pool, 'SELECT * FROM items')).rejects.toThrow('got 2');
  });
});
