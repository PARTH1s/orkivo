import { queryMaybeOne, type Queryable } from '@orkivo/db';

export const IDEMPOTENCY_TTL_SEC = 24 * 60 * 60;

/**
 * Takes the key for this request. Returns true when this request owns it:
 * the key is new, or the old one has expired.
 *
 * When another transaction holds the same key but has not committed yet,
 * Postgres makes this INSERT wait for it. If that one commits, we get false
 * and read its job; if it rolls back, our insert goes through. So the unique
 * key, not a check-then-insert in our code, decides who creates the job.
 */
export async function claimIdempotencyKey(
  db: Queryable,
  claim: { userId: string; key: string; requestHash: string },
): Promise<boolean> {
  const row = await queryMaybeOne(
    db,
    `INSERT INTO idempotency_keys (user_id, key, request_hash, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(secs => $4))
     ON CONFLICT (user_id, key) DO UPDATE
       SET request_hash = EXCLUDED.request_hash, job_id = NULL,
           created_at = now(), expires_at = EXCLUDED.expires_at
       WHERE idempotency_keys.expires_at <= now()
     RETURNING 1`,
    [claim.userId, claim.key, claim.requestHash, IDEMPOTENCY_TTL_SEC],
  );
  return row !== null;
}

export async function attachJob(
  db: Queryable,
  claim: { userId: string; key: string; jobId: string },
): Promise<void> {
  await db.query('UPDATE idempotency_keys SET job_id = $3 WHERE user_id = $1 AND key = $2', [
    claim.userId,
    claim.key,
    claim.jobId,
  ]);
}

export function findIdempotencyKey(
  db: Queryable,
  userId: string,
  key: string,
): Promise<{ requestHash: string; jobId: string } | null> {
  return queryMaybeOne(
    db,
    `SELECT request_hash AS "requestHash", job_id AS "jobId"
     FROM idempotency_keys WHERE user_id = $1 AND key = $2`,
    [userId, key],
  );
}
