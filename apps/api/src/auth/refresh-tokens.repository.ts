import { queryMaybeOne, queryOne, type Queryable } from '@orkivo/db';
import type { Role } from '@orkivo/shared';

export interface RefreshTokenState {
  id: string;
  familyId: string;
  userId: string;
  email: string;
  role: Role;
  revoked: boolean;
  expired: boolean;
  used: boolean;
  /** Used, but so recently that a parallel request is the likely cause. */
  usedWithinGrace: boolean;
}

export async function insertRefreshToken(
  db: Queryable,
  token: { userId: string; familyId: string; tokenHash: string; ttlSec: number },
): Promise<string> {
  const row = await queryOne<{ id: string }>(
    db,
    `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(secs => $4))
     RETURNING id`,
    [token.userId, token.familyId, token.tokenHash, token.ttlSec],
  );
  return row.id;
}

/** Loads and row-locks a token, so two refreshes with the same token run one after the other. */
export function lockRefreshToken(
  db: Queryable,
  tokenHash: string,
  graceSec: number,
): Promise<RefreshTokenState | null> {
  return queryMaybeOne<RefreshTokenState>(
    db,
    `SELECT t.id, t.family_id AS "familyId", t.user_id AS "userId", u.email, u.role,
            t.revoked_at IS NOT NULL AS revoked,
            t.expires_at <= now() AS expired,
            t.used_at IS NOT NULL AS used,
            coalesce(t.used_at > now() - make_interval(secs => $2), false) AS "usedWithinGrace"
     FROM refresh_tokens t JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = $1
     FOR UPDATE OF t`,
    [tokenHash, graceSec],
  );
}

export async function markRefreshTokenUsed(
  db: Queryable,
  id: string,
  replacedBy: string,
): Promise<void> {
  await db.query('UPDATE refresh_tokens SET used_at = now(), replaced_by = $2 WHERE id = $1', [
    id,
    replacedBy,
  ]);
}

export async function revokeFamily(db: Queryable, familyId: string): Promise<void> {
  await db.query(
    'UPDATE refresh_tokens SET revoked_at = now() WHERE family_id = $1 AND revoked_at IS NULL',
    [familyId],
  );
}

export async function revokeFamilyOfToken(db: Queryable, tokenHash: string): Promise<void> {
  await db.query(
    `UPDATE refresh_tokens SET revoked_at = now()
     WHERE revoked_at IS NULL
       AND family_id = (SELECT family_id FROM refresh_tokens WHERE token_hash = $1)`,
    [tokenHash],
  );
}
