# System design — Orange DigiTwin

The reasoning behind the app: what it must do, what it is limited to, which
decisions were made and what was rejected, how ticket sales stay consistent and
how the speed target is reached.

## Requirements

- A digital twin of Nagpur and its metro: a live map, moving trains and
  passenger streams, sensor readings, alerts, ticket sales, gate passages,
  a resale market and revenue figures.
- Three roles: passenger, operator, super admin, with different pages and
  permissions per role.
- Everything is simulated and clearly labelled as such; no real money moves.
- The whole stack starts with one command on Docker Compose.
- Every normal API request answers within 500 ms with 20 concurrent users.

## Limits

- Data is simulated. Fares, passengers, tickets and readings are produced by
  the simulator and labelled *Simulated data*.
- The wallet is capped at ₹5000; top-up amounts are fixed (₹50, ₹100, ₹200, ₹500).
- A train carries at most the per-train place cap from settings (default 150).
- Request bodies are limited to 16 KB; lists returned by the API are limited
  (100 tickets, 12 latest trades, 200 audit entries, 20 flow pairs).
- At most 20 guest accounts can exist; a demo reset can run at most once per
  10 minutes and once per day automatically.
- Readings older than 30 days are dropped by the retention policy; the
  readings chart samples to at most 5000 points.

## Main decisions

### Conditional updates instead of locks

Every rule that parallel requests could break — train places, ticket status,
wallet balance — is a conditional `UPDATE … RETURNING` inside one transaction.
If the condition no longer holds, zero rows come back and the transaction rolls
back. Rejected alternatives: `SELECT … FOR UPDATE` row locks (holds locks
longer, deadlocks under contention) and application-level counters (race between
instances).

### Idempotent purchases

`tickets.request_id` has a unique index. A re-sent purchase request answers with
the ticket it already bought, even after the train has left, so a retried or
duplicated request never charges twice.

### One server process for API and static files

The built React app is served by the same Hono process as the API. Rejected
alternative: a separate static file server — one more container to run and
configure for a demo that must be easy to start.

### Server-sent events instead of polling or websockets

`/api/live` pushes reading snapshots every 15 seconds and alert notifications
instantly over SSE. Rejected alternatives: client polling (wasted requests and
latency) and websockets (more protocol for a one-way stream).

### TimescaleDB for time-series data

Readings and gate events are hypertables with continuous aggregates and
compression. Rejected alternatives: plain PostgreSQL tables (slower scans as
history grows) and a separate time-series database (a second system to run and
back up).

### Cookie sessions, not tokens

Sessions are server-side rows with an HttpOnly, SameSite=Strict cookie.
Rejected alternatives: JWT in local storage (readable by scripts, XSS risk) and
stateless signed cookies (no server-side revocation).

## Consistency and idempotency of ticket sales

- A purchase is one transaction: take places on every train (ascending train id
  order so parallel purchases lock in the same order), debit the wallet only if
  the balance covers the fare, insert the ticket and its legs, write the wallet
  entry. Any failed step rolls everything back.
- Sold out and insufficient funds are detected by zero-row updates, never by
  counting rows first — counting then writing races.
- A repeated `requestId` returns the original ticket with status 200; a
  `requestId` already used by another user gets 409 and never their ticket.
- Refunds free the places and flip the ticket status in one transaction; the
  status condition (`WHERE status = 'valid'`) makes a double refund impossible.
- Gate passages use the same pattern: `WHERE status = 'valid'` for entering and
  `WHERE status = 'inside'` for exiting, so a ticket can never pass twice.
- Resale moves ownership with `WHERE status = 'offered'` and moves money in
  ascending user id order, so two buyers of one offer cannot both win.

## Security and roles

- Sign-in is rate-limited: 10 failed attempts per username and address within
  10 minutes, then 429.
- Passwords are hashed with scrypt (N = 8192, async) and compared in constant time.
- The session cookie is HttpOnly, SameSite=Strict and Secure unless
  `COOKIE_SECURE=false`; sessions expire after 7 days.
- Every `/api` route except health and sign-in requires a session; operator and
  super admin routes check the role.
- Security headers on every response: strict Content-Security-Policy,
  `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  referrer policy, permissions policy, and `Cache-Control: no-store` on API.
- Changing requests from a foreign `Origin` are rejected (403).
- Bodies over 16 KB are rejected (413).
- Super admin actions (guest accounts, audit, reset) are written to the audit log.

## Speed: the 500 ms target

The target is every normal API request within 500 ms with 20 concurrent users.
How it is reached:

- **Indexes where the queries go**: `readings (source_id, metric, time desc)`,
  `ticket_legs (train_id)`, `tickets (bought_at)`, `gate_events (station_id, time desc)`,
  unique `(time, source_id, metric)` on readings and unique `request_id` on tickets.
- **Continuous aggregates**: hourly and daily buckets are materialized by
  TimescaleDB policies, so chart queries read aggregates, not raw rows.
- **Single flight**: concurrent identical expensive queries (stats, events,
  flow, market, revenue) collapse into one database call.
- **Sampling**: chart endpoints spread rows to at most 5000 points.
- **Cache headers**: hashed build assets are cached for a year; API responses
  are never cached, so data stays fresh without a cache layer to invalidate.
- **Connection pool and SSE**: one pool serves all requests; the live stream
  pushes instead of the client polling.

## Faults and recovery

- **Database unreachable**: `/api/health` answers 503; the simulator retries
  every 5 seconds and backfills missed reading intervals (up to 360) after
  reconnecting.
- **Lost connection mid-transaction**: the transaction rolls back; partial
  purchases, refunds or gate passages never persist.
- **Simulator restart**: intervals are backfilled, and the nightly demo reset
  runs at most once per day (the last reset day is stored in the database).
- **Live stream drop**: the hub reconnects its database listener after 5 seconds;
  browsers reconnect their event stream.
- **Bad data or a failed migration**: migrations run as a one-shot job before
  the app starts; a failing step stops the stack instead of half-migrating.
- **Backups**: timestamped dumps, only complete files are kept, newest 14 are
  retained; restore drops and recreates the database in the documented order.
- **Shutdown**: the server ends live streams, closes connections and the pool,
  and force-exits after 10 seconds if a connection refuses to end.