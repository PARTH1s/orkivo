import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { getDatabaseUrl } from './config.js';
import { createPool, type Pool } from './pool.js';

export interface TestDatabase {
  url: string;
  pool: Pool;
  /** Closes the pool and drops the database. */
  drop(): Promise<void>;
}

/**
 * Creates an empty, uniquely named database on the server from DATABASE_URL,
 * so test files can run in parallel without seeing each other's data.
 */
export async function createTestDatabase(): Promise<TestDatabase> {
  const serverUrl = new URL(getDatabaseUrl());
  const name = `orkivo_test_${randomBytes(6).toString('hex')}`;
  await runOnServer(serverUrl, `CREATE DATABASE ${name}`);

  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  const pool = createPool({ connectionString: url.toString(), applicationName: 'orkivo-test' });
  return {
    url: url.toString(),
    pool,
    async drop() {
      await pool.end();
      await runOnServer(serverUrl, `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    },
  };
}

async function runOnServer(serverUrl: URL, sql: string): Promise<void> {
  const url = new URL(serverUrl);
  url.pathname = '/postgres';
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}
