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
- API: http://localhost:3000/health
- Postgres: `localhost:5434`, Redis: `localhost:6380`

## Checks

```sh
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
```
