import { query, queryMaybeOne, type Queryable } from '@orkivo/db';
import type { AuthUser, Role } from '@orkivo/shared';

export interface UserRow extends AuthUser {
  passwordHash: string;
}

const PUBLIC_COLUMNS = 'id, email, role';
const ALL_COLUMNS = `${PUBLIC_COLUMNS}, password_hash AS "passwordHash"`;

export function findUserByEmail(db: Queryable, email: string): Promise<UserRow | null> {
  return queryMaybeOne<UserRow>(db, `SELECT ${ALL_COLUMNS} FROM users WHERE email = $1`, [email]);
}

export function findUserById(db: Queryable, id: string): Promise<AuthUser | null> {
  return queryMaybeOne<AuthUser>(db, `SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = $1`, [id]);
}

/** Returns null when the email is taken. */
export function insertUser(
  db: Queryable,
  user: { email: string; passwordHash: string; role: Role },
): Promise<AuthUser | null> {
  return queryMaybeOne<AuthUser>(
    db,
    `INSERT INTO users (email, password_hash, role) VALUES ($1, $2, $3)
     ON CONFLICT (email) DO NOTHING
     RETURNING ${PUBLIC_COLUMNS}`,
    [user.email, user.passwordHash, user.role],
  );
}

export function listUsers(db: Queryable): Promise<AuthUser[]> {
  return query<AuthUser>(db, `SELECT ${PUBLIC_COLUMNS} FROM users ORDER BY created_at, id`);
}

export function updateUserRole(db: Queryable, id: string, role: Role): Promise<AuthUser | null> {
  return queryMaybeOne<AuthUser>(
    db,
    `UPDATE users SET role = $2 WHERE id = $1 RETURNING ${PUBLIC_COLUMNS}`,
    [id, role],
  );
}

/** Creates an admin, or makes an existing user admin without touching the password. */
export async function upsertAdmin(
  db: Queryable,
  email: string,
  passwordHash: string,
): Promise<{ user: AuthUser; created: boolean }> {
  const row = await queryMaybeOne<AuthUser & { created: boolean }>(
    db,
    `INSERT INTO users (email, password_hash, role) VALUES ($1, $2, 'admin')
     ON CONFLICT (email) DO UPDATE SET role = 'admin'
     RETURNING ${PUBLIC_COLUMNS}, (xmax = 0) AS created`,
    [email, passwordHash],
  );
  const { created, ...user } = row!;
  return { user, created };
}
