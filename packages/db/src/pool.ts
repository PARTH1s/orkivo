import pg from 'pg';

export type Pool = pg.Pool;
export type PoolClient = pg.PoolClient;
/** Anything that can run a query: the pool itself or a client inside a transaction. */
export type Queryable = pg.Pool | pg.PoolClient;

export interface PoolOptions {
  connectionString: string;
  applicationName: string;
  max?: number;
}

export function createPool({ connectionString, applicationName, max = 10 }: PoolOptions): Pool {
  const pool = new pg.Pool({
    connectionString,
    application_name: applicationName,
    max,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
  });
  // An idle client can lose its connection (e.g. Postgres restarts). Without a
  // listener this error would crash the process; the pool replaces the client.
  pool.on('error', (error) => {
    console.error('Idle Postgres client error', error);
  });
  return pool;
}
