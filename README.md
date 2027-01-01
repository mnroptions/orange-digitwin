# Orange DigiTwin

**Live demo: https://nagpurdt.a100.taabi.org**

A digital twin of the city of Nagpur and its metro, with a control room that shows simulated trains moving along the Orange and Aqua lines. Built as a monorepo: `packages/shared` (shared types, map data, simulation), `apps/api` (Hono + PostgreSQL/TimescaleDB backend), `apps/web` (React + Vite frontend).

## Documentation

All project documentation lives in [docs/README.md](docs/README.md) — the index page with links to the architecture, system design, database, API, operations and user guides.

## Simulated data

**Simulated data.** All fares, passengers, tickets, trains and measurements are simulated for this demo. The app carries a "Simulated data" badge and the footer note: *"Simulation. Not an official service of Maha Metro or the city."*

## Start with Docker

You need Docker and Docker Compose, nothing else (the database password is generated for you):

```sh
scripts/start.sh
```

This creates a `.env` file with a random database password (if missing), builds the image, starts the database, runs migrations and seed data, and waits until the services are healthy. Then open:

- **http://127.0.0.1:8470** — the app

Or step by step:

```sh
cp .env.example .env   # then set POSTGRES_PASSWORD
docker compose up -d --build --wait
```

### Demo accounts

| Username | Password | Role |
|---|---|---|
| `demouser` | `demouser` | Passenger |
| `demoadmin` | `demoadmin` | Operator |
| `superadmin` | `superadmin` | Super admin |

### Environment variables

| Variable | Default | Description |
|---|---|---|
| `POSTGRES_PASSWORD` | — | **Required.** Password for the database user `twin`. |
| `APP_PORT` | `8470` | Host port published on `127.0.0.1`. |
| `PORT` | `8080` | Port the app listens on inside the container. |
| `COOKIE_SECURE` | `true` | Set session cookies only over HTTPS; set to `false` for local http development. |
| `TRUST_PROXY` | `true` | Trust `X-Forwarded-*` headers from a reverse proxy. |
| `SIM_INTERVAL_MS` | `10000` | Milliseconds between two simulation ticks. |
| `DATABASE_URL` | *(empty)* | Full connection string; empty means `postgres://twin:<password>@db:5432/twin`. |

## Backup

```sh
docker compose --profile tools run --rm backup
```

Writes a timestamped file `backup-YYYYMMDD-HHMMSS.dump` into the `backups` volume. Only complete files get their final name (a partial dump is written to a temp file and moved into place only on success). The newest 14 backups are kept; older ones are deleted automatically.

## Restore

```sh
docker compose --profile tools run --rm restore            # newest backup
docker compose --profile tools run --rm restore backup-20261231-120000.dump   # or a named file
```

The restore ends every other connection to the database, drops and recreates it, creates the TimescaleDB extension in version 2.32.2, runs `timescaledb_pre_restore()`, `pg_restore` and `timescaledb_post_restore()` in that order. Any failing step stops the script with an error. The app and the simulator reconnect to the database by themselves afterwards.

## Architecture

How the pieces fit together. The diagrams below are the same ones the public `/architecture` page shows, with a step-by-step tour beside each. They carry their own animation: dots travel along the arrows in step order. Phases 2 to 4 are planned, not built.

**Phase 1 — today**
<img src="docs/diagrams/phase-1-today.svg" alt="Phase 1, today: browser, HTTPS entry, app, simulator, migrations, database and backup" width="840">

**Phase 2 — live data**
<img src="docs/diagrams/phase-2-live-data.svg" alt="Phase 2, planned: train, gate and sensor feeds through a message queue and validation" width="840">

**Phase 3 — scale**
<img src="docs/diagrams/phase-3-scale.svg" alt="Phase 3, planned: load balancer, app instances, cache, read replica, object storage and a CDN" width="840">

**Phase 4 — city platform**
<img src="docs/diagrams/phase-4-city-platform.svg" alt="Phase 4, planned: stream processing, forecasts, open API, mobile app, single sign-on, monitoring and a second site" width="840">

**The whole platform**
<img src="docs/diagrams/overall-future.svg" alt="The whole platform: all four phases, with phases 2 to 4 planned, not built" width="840">

## Map data sources and licences

| What | Source | Licence |
|---|---|---|
| City border, roads, lakes, rivers, sites, metro track and station positions (`data/map.json`, `data/metro.json`) | OpenStreetMap, relations 12969115 (city), 9565725 (Orange Line), 10659361 (Aqua Line), through the Overpass API | ODbL 1.0, © OpenStreetMap contributors |
| Station names in English and Marathi, opening dates, layout | Wikipedia, "List of Nagpur Metro stations" | CC BY-SA 4.0 |
| `apps/web/public/logos/nagpur-metro.png` | Wikimedia Commons, "File:Nagpur Metro Logo.png" | Listed there as public domain; trademark of Maharashtra Metro Rail Corporation Limited |
| `apps/web/public/logos/nagpur-municipal-corporation.png` | English Wikipedia, "File:Nagpur Municipal Corporation logo.png" | **Not free**: listed there as fair use; emblem of the Nagpur Municipal Corporation |

The two logos are shown only on the "About and credits" page to name the real organisations. They are never the brand of this app, and no connection with these organisations is claimed. Details: `data/SOURCES.md`.

## Development

```sh
npm ci                 # install dependencies
npm run typecheck     # TypeScript over all workspace tsconfigs
npm test              # vitest (needs a local TimescaleDB; test databases are created automatically)
npm run build         # apps/web/dist + apps/api/dist bundles
npm run db:migrate   # run migrations against DATABASE_URL
npm run db:seed      # seed reference data and demo users
npm run demo:reset   # wipe and re-seed a demo database
npm start            # run the built server (apps/api/dist/server.js)
npm run sim         # run the train simulator (apps/api/dist/sim/index.js)
```

For local development with a hot-reloading frontend: `npm --workspace apps/web run dev` proxies `/api` to `http://127.0.0.1:8080`, where `npm start` is running.

`tools/app.sh` is a helper for a local PostgreSQL at `127.0.0.1:5432` (database `twin_dev`, port 8080): `tools/app.sh fresh|restart|stop|logs`.

### Project structure

- `packages/shared` — shared types, map/metro data, simulation logic
- `apps/api` — Hono server, Drizzle ORM schemas and migrations, train simulator
- `apps/web` — React frontend (Vite + Tailwind), built into `apps/web/dist` and served by the api
- `db/init` — database initialization script pinning TimescaleDB to version 2.32.2
- `scripts` — `start.sh`, `backup.sh`, `restore.sh`
