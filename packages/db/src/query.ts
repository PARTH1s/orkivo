import type { QueryResultRow } from 'pg';
import type { Queryable } from './pool.js';

/**
 * Runs a parameterized query and returns its rows. Values always go in
 * `params` as $1, $2...; never build SQL from user input.
 *
 * Note: pg returns bigint (e.g. COUNT(*)) as a string. Cast in SQL (`::int`)
 * when the number is known to be small.
 */
export async function query<Row extends QueryResultRow>(
  db: Queryable,
  sql: string,
  params: readonly unknown[] = [],
): Promise<Row[]> {
  const result = await db.query<Row>(sql, params as unknown[]);
  return result.rows;
}

/** Returns the only row, or throws when there are zero or several. */
export async function queryOne<Row extends QueryResultRow>(
  db: Queryable,
  sql: string,
  params: readonly unknown[] = [],
): Promise<Row> {
  const rows = await query<Row>(db, sql, params);
  if (rows.length !== 1) {
    throw new Error(`Expected exactly one row, got ${rows.length}`);
  }
  return rows[0]!;
}

/** Returns the only row or null, and throws when there are several. */
export async function queryMaybeOne<Row extends QueryResultRow>(
  db: Queryable,
  sql: string,
  params: readonly unknown[] = [],
): Promise<Row | null> {
  const rows = await query<Row>(db, sql, params);
  if (rows.length > 1) {
    throw new Error(`Expected at most one row, got ${rows.length}`);
  }
  return rows[0] ?? null;
}
