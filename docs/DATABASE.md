# Database — Orange DigiTwin

One PostgreSQL database with the TimescaleDB extension: ordinary relational
tables for people, tickets and settings, and two hypertables for the fast-moving
time-series data (sensor readings and gate passages).

## Entity-relationship diagram

```mermaid
erDiagram
  users ||--o{ sessions : "signs in with"
  users ||--|| wallets : "owns exactly one"
  users ||--o{ wallet_entries : "money history of"
  users ||--o{ tickets : "buys"
  users ||--o{ gate_events : "passes gates with"
  users ||--o{ login_attempts : "failed sign-ins"
  users ||--o{ audit_log : "actions recorded in"
  users ||--o{ alerts : "acknowledges"
  tickets ||--o{ ticket_legs : "one row per train"
  tickets ||--o{ gate_events : "passages of"
  tickets ||--o{ wallet_entries : "fare or refund entry"
  ticket_legs }o--|| train_places : "sells places on"
  stations ||--o{ ticket_legs : "leg from or to"
  stations ||--o{ gate_events : "gate at"
  stations ||--o{ readings : "sensor readings of"
  sites ||--o{ readings : "sensor readings of"
  stations ||--o{ alerts : "alert about"
```

## Tables

| Table | Kind | Purpose |
|---|---|---|
| `stations` | ordinary | Metro stations: id, English and Marathi names, lines, map position, opening year, layout, interchange flag |
| `sites` | ordinary | City sites (air quality and traffic sensors): id, name, map position |
| `users` | ordinary | Accounts: id, username, scrypt password hash, role (`passenger`, `operator`, `superadmin`), demo flag |
| `sessions` | ordinary | Server-side sessions: id, user, creation and expiry (7 days), ip, user agent |
| `settings` | ordinary, single row | Alert thresholds and the per-train place cap |
| `tickets` | ordinary | Ticket: id, user, from/to station, amount, status (`valid`, `inside`, `used`, `offered`, `refunded`), code, bought_at, request_id |
| `ticket_legs` | ordinary | One row per train of a ticket: line, train, stations, departure and arrival, km |
| `train_places` | ordinary | One guarded counter per train: places sold so far |
| `wallets` | ordinary | Balance per user |
| `wallet_entries` | ordinary | Every money movement: time, amount, kind (`seed`, `topup`, `ticket`, `refund`, `offer_buy`, `offer_sale`), ticket |
| `gate_events` | hypertable | Every gate passage: id, time, ticket, user, station, direction (`enter`/`exit`), result (`entered`, `exited`, `refused`), reason |
| `readings` | hypertable | Sensor readings: time, source id, metric, value |
| `latest_readings` | ordinary | Newest value per source and metric, kept in sync by the simulator |
| `alerts` | ordinary | Threshold breaches: source, metric, value, threshold, status, note, who acknowledged |
| `login_attempts` | ordinary | Failed sign-ins per username and ip, for the rate limit |
| `audit_log` | ordinary | Super admin actions and sign-ins: time, username, action, target |
| `schema_migrations` | ordinary | Which migration version ran |
| `demo_reset` | ordinary, single row | The day of the last nightly demo reset, so a restart cannot reset twice |

## Hypertables, retention and compression

| Object | Chunk | Policies |
|---|---|---|
| `readings` | 1 day | Retention: drop rows after **30 days**. Compression after **7 days**, segmented by `source_id, metric`, ordered by `time desc` |
| `gate_events` | 1 day | No retention policy: gate history is small and wanted |

### Continuous aggregates

| Aggregate | Window | Refresh |
|---|---|---|
| `readings_hourly` | last 8 days, refreshed every 10 minutes | serves `/api/readings?bucket=hour` |
| `readings_daily` | last 7 days, refreshed every hour | serves `/api/readings?bucket=daily` |

Both aggregates include current, not-yet-materialised data, so charts never
show a hole at the recent end.

## Indexes that keep queries fast

| Index | Why |
|---|---|
| `readings (time, source_id, metric)` unique | one row per source, metric and time; exact dedup on backfill |
| `readings (source_id, metric, time desc)` | single-series queries never touch other series in the window |
| `gate_events (ticket_id)` | refund and flow joins by ticket |
| `gate_events (station_id, time desc)` | flow per station over a window |
| `ticket_legs (train_id)` | counting sold places per train without scanning all legs |
| `tickets (bought_at)` | today's sales and revenue totals |
| `tickets (request_id)` unique | idempotent purchases |

## Migrations

| Version | Name |
|---|---|
| 001 | core tables: users, sessions, wallets, tickets, legs, settings, alerts, sites, stations, audit log, login attempts |
| 002 | hypertables for readings and gate events, their indexes, latest_readings |
| 003 | continuous aggregates, retention and compression policies |
| 004 | aggregates include current data (`materialized_only = false`) |
| 005 | index on `ticket_legs (train_id)` |
| 006 | index on `readings (source_id, metric, time desc)` |
| 007 | `train_places` counter and unique `tickets.request_id` |
| 008 | hourly aggregate window covers the largest query window |
| 009 | index on `tickets (bought_at)` |
| 010 | `demo_reset` row storing the last nightly reset day |

Migrations run as a one-shot job before the app starts; each one is idempotent
(`IF NOT EXISTS`), so re-running is harmless.