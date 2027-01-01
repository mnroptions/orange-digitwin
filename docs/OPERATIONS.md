# Operations — Orange DigiTwin

Everything needed to start, update, back up and repair the stack, written from the
files that actually ship: `compose.yaml`, `scripts/start.sh`, `scripts/backup.sh`,
`scripts/restore.sh` and `.env.example`.

## Before you start

- Docker and Docker Compose v2 installed and the Docker daemon running.
- Nothing else. There is no system-wide database or Node service to install.

## Start

```bash
scripts/start.sh
```

One command does everything:

1. If `.env` does not exist yet, it generates a random database password and writes
   `POSTGRES_PASSWORD=<random>` to `.env` (never printed).
2. Runs `docker compose up -d --build --wait`: builds the app image, starts the
   database, runs migrations and seed data, then starts the web app and the simulator.
   `--wait` blocks until every service is healthy.
3. Prints the address the app is published on, e.g. `http://127.0.0.1:8470`.

Without `.env` (or with an empty `POSTGRES_PASSWORD`), `docker compose` fails immediately
with a clear message — the stack cannot start without a database password.

### Services

| Service | Image / build | What it does |
|---|---|---|
| `db` | `timescale/timescaledb-ha:pg18` | TimescaleDB database, internal port 5432, not published. Volume `pgdata`. |
| `migrate` | app build, one-shot | Runs migrations, then seed data. Must succeed before `app` and `sim` start. |
| `app` | app build | Web + API server, published on `127.0.0.1:${APP_PORT:-8470}`. Has a health check against `/api/health`. |
| `sim` | app build | Train and sensor simulator, writes readings on every tick (`SIM_INTERVAL_MS`, default 10 s). |
| `backup` | `timescale/timescaledb-ha:pg18`, profile `tools` | On-demand `pg_dump` into the `backups` volume. |
| `restore` | `timescale/timescaledb-ha:pg18`, profile `tools` | On-demand `pg_restore` from the newest (or a named) backup. |

### Environment variables (`.env`)

| Variable | Default | Meaning |
|---|---|---|
| `POSTGRES_PASSWORD` | — (required) | Database password for user `twin`. |
| `APP_PORT` | `8470` | Published port on `127.0.0.1`. |
| `PORT` | `8080` | Port the app listens on inside its container. |
| `COOKIE_SECURE` | `true` | Session cookie sent over HTTPS only; set `false` only for plain-http local development. |
| `TRUST_PROXY` | `true` | Trust `X-Forwarded-*` headers from the HTTPS reverse proxy in front of the app. |
| `SIM_INTERVAL_MS` | `10000` | Milliseconds between simulator ticks. |
| `DATABASE_URL` | empty | Full connection string; leave empty to use `postgres://twin:<password>@db:5432/twin` on the compose network. |

## Update

```bash
git pull
docker compose up -d --build --wait
```

Rebuilds the image, restarts changed services. `migrate` re-runs on every start but is
idempotent: applied migrations are recorded in `schema_migrations` and skipped. Data in
the `pgdata` volume is untouched by a deploy.

## Backup

```bash
docker compose --profile tools run --rm backup
```

Writes a timestamped custom-format dump into the `backups` volume. The dump is written to
a `.partial` file and renamed only after `pg_dump` succeeds, so a failed dump never
leaves a broken backup. The newest **14** backups are kept; older ones are deleted.

## Restore

```bash
docker compose --profile tools run --rm restore            # newest backup
docker compose --profile tools run --rm restore backup-20260101-120000.dump   # named file
```

Ends other connections, drops and recreates the database, then runs
`timescaledb_pre_restore` → `pg_restore` → `timescaledb_post_restore`. Any failing
step stops the script with an error.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `docker compose config` (or `up`) fails with "POSTGRES_PASSWORD is required" | `.env` is missing or has no password. Run `scripts/start.sh`, or copy `.env.example` to `.env` and set a value. This is deliberate: the stack must never start without a database password. |
| `db` not healthy, app waits | The database container is still initialising (first start creates the volume and runs init scripts). Wait for the health check; if it stays down, `docker compose logs db` shows why. |
| `migrate` exits non-zero | A migration failed; earlier successful ones are recorded in `schema_migrations` and will not re-run. Fix the SQL, then `docker compose up -d` again. |
| App health check fails | `docker compose logs app`; then `docker compose restart app`. The health endpoint is `/api/health` — if the database is unreachable it answers 503. |
| Port already in use on start | Change `APP_PORT` in `.env` and start again. |
| Charts empty after a long outage | The simulator backfills up to 360 missed intervals automatically; the daily demo reset also runs. Wait one tick (`SIM_INTERVAL_MS`) and reload. |
| 429 on sign-in | More than 10 failed sign-ins per username and address within 10 minutes. Wait for the window to pass; there is no bypass. |
| "Reset ran too recently" | Demo resets have a 10-minute cooldown between runs; try again later. |

## Logs

```bash
docker compose logs -f app      # API and web server
docker compose logs -f sim      # simulator
docker compose logs -f db       # database
```

## Demo reset

Super admins can trigger a demo reset from the admin page. It clears demo ticket and
gate activity, and one also runs automatically at 03:00 India time each day. Resets are
refused if one ran in the last 10 minutes.