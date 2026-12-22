import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool, PoolClient } from './pool.js';
import { query } from './query.js';
import { withTransaction } from './transaction.js';

/** The migrations shipped with this package (same path from src/ and dist/). */
export const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations', import.meta.url));

const FILE_NAME = /^(\d{4})_([a-z0-9_]+)\.sql$/;
/** Fixed key for pg_advisory_lock, so only one process migrates at a time. */
const LOCK_KEY = 4_172_026;

export interface Migration {
  version: string;
  name: string;
  sql: string;
  checksum: string;
}

export interface MigrateOptions {
  dir?: string;
  lockTimeoutMs?: number;
  log?: (message: string) => void;
}

export interface MigrateResult {
  applied: string[];
}

export async function loadMigrations(dir: string): Promise<Migration[]> {
  const files = (await readdir(dir)).filter((file) => file.endsWith('.sql')).sort();
  const migrations: Migration[] = [];
  for (const file of files) {
    const match = FILE_NAME.exec(file);
    if (!match) {
      throw new Error(`Bad migration file name "${file}". Expected e.g. 0002_create_users.sql`);
    }
    const [, version, name] = match as unknown as [string, string, string];
    if (migrations.some((migration) => migration.version === version)) {
      throw new Error(`Two migrations share version ${version}`);
    }
    // Normalise line endings so a Windows checkout gives the same checksum.
    const sql = (await readFile(join(dir, file), 'utf8')).replace(/\r\n/g, '\n');
    const checksum = createHash('sha256').update(sql).digest('hex');
    migrations.push({ version, name, sql, checksum });
  }
  return migrations;
}

/** Applies pending migrations, each in its own transaction. Safe to run concurrently. */
export async function migrate(pool: Pool, options: MigrateOptions = {}): Promise<MigrateResult> {
  const { dir = MIGRATIONS_DIR, lockTimeoutMs = 30_000, log = () => {} } = options;
  const migrations = await loadMigrations(dir);

  const lockClient = await pool.connect();
  try {
    await acquireLock(lockClient, lockTimeoutMs);
    try {
      return await applyPending(pool, migrations, log);
    } finally {
      await lockClient.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]);
    }
  } finally {
    lockClient.release();
  }
}

async function acquireLock(client: PoolClient, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const [row] = await query<{ locked: boolean }>(
      client,
      'SELECT pg_try_advisory_lock($1) AS locked',
      [LOCK_KEY],
    );
    if (row?.locked) return;
    if (Date.now() >= deadline) {
      throw new Error(`Another process is migrating; gave up after ${timeoutMs} ms`);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

async function applyPending(
  pool: Pool,
  migrations: Migration[],
  log: (message: string) => void,
): Promise<MigrateResult> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version    text PRIMARY KEY,
      name       text NOT NULL,
      checksum   text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
  const applied = await query<{ version: string; name: string; checksum: string }>(
    pool,
    'SELECT version, name, checksum FROM schema_migrations ORDER BY version',
  );

  const byVersion = new Map(migrations.map((migration) => [migration.version, migration]));
  for (const row of applied) {
    const file = byVersion.get(row.version);
    if (!file) {
      throw new Error(`Migration ${row.version}_${row.name} was applied but its file is missing`);
    }
    if (file.checksum !== row.checksum) {
      throw new Error(
        `Migration ${row.version}_${row.name} was edited after it was applied. ` +
          'Add a new migration instead.',
      );
    }
  }

  const latest = applied.at(-1)?.version;
  const done = new Set(applied.map((row) => row.version));
  const pending = migrations.filter((migration) => !done.has(migration.version));
  const late = pending.find((migration) => latest !== undefined && migration.version < latest);
  if (late) {
    throw new Error(
      `Migration ${late.version}_${late.name} sorts before the already applied ${latest}. ` +
        'Renumber it after the latest migration.',
    );
  }

  for (const migration of pending) {
    await withTransaction(pool, async (client) => {
      await client.query(migration.sql);
      await client.query(
        'INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)',
        [migration.version, migration.name, migration.checksum],
      );
    }).catch((error: unknown) => {
      throw new Error(`Migration ${migration.version}_${migration.name} failed`, { cause: error });
    });
    log(`Applied ${migration.version}_${migration.name}`);
  }
  return { applied: pending.map((migration) => `${migration.version}_${migration.name}`) };
}
