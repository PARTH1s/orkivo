import { query, queryMaybeOne, queryOne, type Queryable } from '@orkivo/db';
import type { Job, JobStatus } from '@orkivo/shared';

interface JobRow {
  id: string;
  queue: string;
  type: string;
  payload: unknown;
  status: JobStatus;
  priority: number;
  runAt: Date;
  attempt: number;
  maxAttempts: number;
  timeoutMs: number;
  result: unknown;
  lastError: string | null;
  createdBy: string | null;
  cancelRequestedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  finishedAt: Date | null;
  /** created_at as Postgres text: keeps the microseconds a JS Date would drop. */
  cursorTs: string;
}

const SELECT_JOB = `
  SELECT j.id, q.name AS queue, j.type, j.payload, j.status, j.priority,
         j.run_at AS "runAt", j.attempt, j.max_attempts AS "maxAttempts",
         j.timeout_ms AS "timeoutMs", j.result, j.last_error AS "lastError",
         j.created_by AS "createdBy", j.cancel_requested_at AS "cancelRequestedAt",
         j.created_at AS "createdAt", j.updated_at AS "updatedAt",
         j.finished_at AS "finishedAt", j.created_at::text AS "cursorTs"
  FROM jobs j JOIN queues q ON q.id = j.queue_id`;

const iso = (date: Date | null) => date?.toISOString() ?? null;

function toJob(row: JobRow): Job {
  const { cursorTs, ...fields } = row;
  void cursorTs; // internal, only for the page cursor
  return {
    ...fields,
    runAt: row.runAt.toISOString(),
    cancelRequestedAt: iso(row.cancelRequestedAt),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    finishedAt: iso(row.finishedAt),
  };
}

export interface NewJob {
  queueId: string;
  type: string;
  payload: unknown;
  priority: number;
  runAt?: string;
  maxAttempts: number;
  timeoutMs: number;
  createdBy: string;
}

export function findQueueId(db: Queryable, name: string): Promise<{ id: string } | null> {
  return queryMaybeOne(db, 'SELECT id FROM queues WHERE name = $1', [name]);
}

/** Inserts a job; `runsNow` says whether a worker can take it right away. */
export async function insertJob(
  db: Queryable,
  job: NewJob,
): Promise<{ id: string; runsNow: boolean }> {
  return queryOne(
    db,
    `INSERT INTO jobs (queue_id, type, payload, priority, run_at, max_attempts, timeout_ms, created_by)
     VALUES ($1, $2, $3, $4, coalesce($5::timestamptz, now()), $6, $7, $8)
     RETURNING id, run_at <= now() AS "runsNow"`,
    [
      job.queueId,
      job.type,
      JSON.stringify(job.payload),
      job.priority,
      job.runAt ?? null,
      job.maxAttempts,
      job.timeoutMs,
      job.createdBy,
    ],
  );
}

export async function findJob(db: Queryable, id: string): Promise<Job | null> {
  const row = await queryMaybeOne<JobRow>(db, `${SELECT_JOB} WHERE j.id = $1`, [id]);
  return row && toJob(row);
}

export interface JobFilter {
  statuses?: JobStatus[];
  queue?: string;
  type?: string;
  /** Rows strictly after this (created_at, id) in newest-first order. */
  after?: { createdAt: string; id: string };
  limit: number;
}

export interface JobListing {
  jobs: Job[];
  /** Position of the last returned row, if there may be more. */
  last: { createdAt: string; id: string } | null;
}

/**
 * Newest first. Many jobs can share a created_at (one transaction, one now()),
 * so id breaks ties and the cursor holds both.
 */
export async function listJobs(db: Queryable, filter: JobFilter): Promise<JobListing> {
  const where: string[] = [];
  const params: unknown[] = [];
  const param = (value: unknown) => `$${params.push(value)}`;

  if (filter.statuses?.length) where.push(`j.status = ANY(${param(filter.statuses)})`);
  if (filter.queue) where.push(`q.name = ${param(filter.queue)}`);
  if (filter.type) where.push(`j.type = ${param(filter.type)}`);
  if (filter.after) {
    where.push(
      `(j.created_at, j.id) < (${param(filter.after.createdAt)}::timestamptz, ${param(filter.after.id)}::uuid)`,
    );
  }

  const rows = await query<JobRow>(
    db,
    `${SELECT_JOB}
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY j.created_at DESC, j.id DESC
     LIMIT ${param(filter.limit + 1)}`,
    params,
  );
  const page = rows.slice(0, filter.limit);
  const lastRow = page.at(-1);
  return {
    jobs: page.map(toJob),
    last:
      rows.length > filter.limit && lastRow
        ? { createdAt: lastRow.cursorTs, id: lastRow.id }
        : null,
  };
}
