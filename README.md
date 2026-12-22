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
- API: http://localhost:3000/health/live (process up), `/health/ready` (database and Redis reachable)
- Postgres: `localhost:5434`, Redis: `localhost:6380`

## Database

Schema changes are plain SQL files in `packages/db/migrations`, named `NNNN_description.sql` and applied in order. `npm run dev` applies pending ones; to run them alone use `npm run db:migrate`.

- Never edit a migration that has been applied: the runner stores a checksum and refuses to continue. Add a new one instead.
- Each migration runs in its own transaction and an advisory lock keeps two processes from migrating at once.

## Checks

```sh
npm run format:check
npm run lint
npm run typecheck
npm test        # needs `docker compose up -d`: tests use real Postgres and Redis
npm run build
```
