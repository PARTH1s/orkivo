import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate, MIGRATIONS_DIR } from './migrations.js';
import { query } from './query.js';
import { createTestDatabase, type TestDatabase } from './testing.js';

let db: TestDatabase;
let dir: string;

beforeEach(async () => {
  db = await createTestDatabase();
  dir = await mkdtemp(join(tmpdir(), 'orkivo-migrations-'));
});

afterEach(async () => {
  await db.drop();
  await rm(dir, { recursive: true, force: true });
});

const write = (file: string, sql: string) => writeFile(join(dir, file), sql);

async function versions(): Promise<string[]> {
  const rows = await query<{ version: string }>(
    db.pool,
    'SELECT version FROM schema_migrations ORDER BY version',
  );
  return rows.map((row) => row.version);
}

async function tableExists(name: string): Promise<boolean> {
  const rows = await query(db.pool, 'SELECT 1 FROM pg_tables WHERE tablename = $1', [name]);
  return rows.length === 1;
}

describe('migrate', () => {
  it('applies pending migrations in order', async () => {
    await write('0002_add_b.sql', 'ALTER TABLE a ADD COLUMN b int;');
    await write('0001_create_a.sql', 'CREATE TABLE a (id int);');

    expect(await migrate(db.pool, { dir })).toEqual({
      applied: ['0001_create_a', '0002_add_b'],
    });
    expect(await versions()).toEqual(['0001', '0002']);
  });

  it('changes nothing when run twice', async () => {
    await write('0001_create_a.sql', 'CREATE TABLE a (id int);');
    await migrate(db.pool, { dir });
    expect(await migrate(db.pool, { dir })).toEqual({ applied: [] });
  });

  it('applies only the new migration on a later run', async () => {
    await write('0001_create_a.sql', 'CREATE TABLE a (id int);');
    await migrate(db.pool, { dir });
    await write('0002_create_b.sql', 'CREATE TABLE b (id int);');
    expect(await migrate(db.pool, { dir })).toEqual({ applied: ['0002_create_b'] });
  });

  it('gives the same checksum for CRLF and LF line endings', async () => {
    await write('0001_create_a.sql', 'CREATE TABLE a (id int);\r\n');
    await migrate(db.pool, { dir });
    await write('0001_create_a.sql', 'CREATE TABLE a (id int);\n');
    await expect(migrate(db.pool, { dir })).resolves.toEqual({ applied: [] });
  });

  it('refuses an applied migration that was edited', async () => {
    await write('0001_create_a.sql', 'CREATE TABLE a (id int);');
    await migrate(db.pool, { dir });
    await write('0001_create_a.sql', 'CREATE TABLE a (id bigint);');
    await expect(migrate(db.pool, { dir })).rejects.toThrow('was edited after it was applied');
  });

  it('refuses when an applied migration file is missing', async () => {
    await write('0001_create_a.sql', 'CREATE TABLE a (id int);');
    await migrate(db.pool, { dir });
    await rm(join(dir, '0001_create_a.sql'));
    await expect(migrate(db.pool, { dir })).rejects.toThrow('its file is missing');
  });

  it('refuses a new migration numbered before the latest applied one', async () => {
    await write('0002_create_b.sql', 'CREATE TABLE b (id int);');
    await migrate(db.pool, { dir });
    await write('0001_create_a.sql', 'CREATE TABLE a (id int);');
    await expect(migrate(db.pool, { dir })).rejects.toThrow('sorts before the already applied');
  });

  it('refuses badly named files', async () => {
    await write('create_a.sql', 'CREATE TABLE a (id int);');
    await expect(migrate(db.pool, { dir })).rejects.toThrow('Bad migration file name');
  });

  it('rolls back a failing migration and keeps the earlier ones', async () => {
    await write('0001_create_a.sql', 'CREATE TABLE a (id int);');
    await write('0002_broken.sql', 'CREATE TABLE b (id int); SELECT * FROM missing_table;');

    await expect(migrate(db.pool, { dir })).rejects.toThrow('Migration 0002_broken failed');
    expect(await versions()).toEqual(['0001']);
    expect(await tableExists('a')).toBe(true);
    expect(await tableExists('b')).toBe(false);
  });

  it('applies each migration once when several processes run at the same time', async () => {
    await write('0001_create_a.sql', 'CREATE TABLE a (id int);');
    await write('0002_slow.sql', 'SELECT pg_sleep(0.3); CREATE TABLE b (id int);');

    const results = await Promise.all([1, 2, 3].map(() => migrate(db.pool, { dir })));

    expect(results.flatMap((result) => result.applied).sort()).toEqual([
      '0001_create_a',
      '0002_slow',
    ]);
    expect(await versions()).toEqual(['0001', '0002']);
  });

  it('applies the migrations shipped with the package', async () => {
    await migrate(db.pool);
    await expect(migrate(db.pool, { dir: MIGRATIONS_DIR })).resolves.toEqual({ applied: [] });
  });
});
