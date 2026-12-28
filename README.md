# Orkivo

Distributed job scheduling and workflow platform with a live dashboard.

> Work in progress. The project skeleton is in place; the job queue comes next.

## Structure

| Path              | What it is                              |
| ----------------- | --------------------------------------- |
| `apps/api`        | NestJS REST API                         |
| `apps/worker`     | Worker and scheduler processes          |
| `apps/web`        | React dashboard (Vite, Tailwind)        |
| `packages/shared` | Types and constants shared by every app |
| `packages/db`     | PostgreSQL access layer (raw SQL)       |

## Run locally

Needs Node 24 (22.12+ also works) and Docker.

```sh
npm ci
cp .env.example .env
docker compose up -d
npm run dev
```

- Web: http://localhost:5173
- API: http://localhost:3000/api/health/live (process up), `/health/ready` (database and Redis reachable)
- Postgres: `localhost:5434`, Redis: `localhost:6380`

## Database

Schema changes are plain SQL files in `packages/db/migrations`, named `NNNN_description.sql` and applied in order. `npm run dev` applies pending ones; to run them alone use `npm run db:migrate`.

- Never edit a migration that has been applied: the runner stores a checksum and refuses to continue. Add a new one instead.
- Each migration runs in its own transaction and an advisory lock keeps two processes from migrating at once.

## Auth

- `POST /api/auth/register`, `/login`, `/refresh`, `/logout` and `GET /api/auth/me`
- The access token (JWT, 15 minutes) comes in the response body; the client keeps it in memory. The refresh token is an httpOnly, SameSite=Strict cookie and only its hash is stored.
- Refresh tokens rotate on every use. Reusing an old one revokes that login's whole token family, except within 10 seconds, so two tabs refreshing together do not log the user out.
- Every endpoint needs a login unless marked public. Roles: `viewer` < `operator` < `admin`; new accounts are viewers.
- Create the first admin (or promote an existing user):

  ```sh
  ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a long password' npm run create-admin
  ```

Errors always have the shape `{ "error": { "code": "...", "message": "...", "details": [...] } }`.

## Jobs API

- `POST /api/jobs` (operator or admin) with a `type`, its `payload` and optional `queue`, `priority` (-100 to 100), `runAt`, `maxAttempts` and `timeoutMs`. Job types and their payloads are defined in `packages/shared/src/jobs.ts`; unknown types are refused.
- Send an `Idempotency-Key` header to make retries safe: the same key with the same body returns the same job (header `Idempotency-Replayed: true`), a different body with that key gets 422. Keys are per user and last 24 hours. Parallel requests with one key create one job, because a unique key in Postgres decides, not a check in code.
- `GET /api/jobs/:id` and `GET /api/jobs?status=queued,dead&queue=default&type=demo.sleep&limit=25&cursor=...`, newest first with cursor pagination.
- After a job that can run now is committed, the API publishes on Redis so idle workers wake up. Workers will also poll, so a lost message only delays a job.

## Web app

- Login and register pages; the session survives a reload through the refresh cookie.
- The access token lives only in memory. When requests get 401, the client refreshes once, however many requests failed together, and retries them.
- Pages and nav items can require a role. This only hides things; the API enforces every role check.
- Light and dark mode follow the system setting.

## Checks

```sh
npm run format:check
npm run lint
npm run typecheck
npm test        # needs `docker compose up -d`: tests use real Postgres and Redis
npm run build
```
