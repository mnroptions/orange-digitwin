# Architecture — Orange DigiTwin

Two pictures of the system: the architecture that runs **today** (phase 1), and
the architecture that is **planned** for later phases. Everything in the second
half of this page is planned and not built; it is marked PLANNED where it
appears. The deployment stays on Docker Compose throughout — no Kubernetes.

## Current architecture — phase 1, today

### System context

One server process serves the JSON API, the built web app and the live event
stream. A second process simulates the city: sensor readings, train
timetables, demo tickets and gate passages. Both write to the same database.

```mermaid
flowchart TB
  browser["Browser<br/>passenger, operator, super admin"]
  proxy["HTTPS reverse proxy<br/>terminates TLS, forwards to the app"]
  subgraph compose["Docker Compose stack"]
    app["app container — Hono server<br/>API + built web app + live stream<br/>listens on 8080 inside the container"]
    sim["sim container — simulator<br/>readings, alerts, demo tickets, gate passages"]
    migrate["migrate container — one-shot job<br/>migrations and seed data"]
    db[("TimescaleDB<br/>port 5432, internal network only")]
  end
  browser -->|HTTPS| proxy --> app
  app <--> db
  sim --> db
  migrate --> db
```

### Containers and ports

| Container | Image | Ports | Role |
|---|---|---|---|
| `app` | built from the repository Dockerfile | 8080 inside the container, published on the loopback interface at `APP_PORT` (default 8470) | Hono server: API, static web app, live event stream |
| `db` | `timescale/timescaledb-ha:pg18` | 5432, internal to the compose network, never published | relational tables, hypertables, continuous aggregates |
| `sim` | same build as `app` | none | simulator loop: readings, alerts, demo tickets and gate passages |
| `migrate` | same build as `app` | none | one-shot: runs migrations and seed data, then exits |
| `backup`, `restore` | `timescale/timescaledb-ha:pg18` | none, profile `tools` | on-demand dump and restore into the backups volume |

### Parts of the code

| Part | Responsibility |
|---|---|
| `packages/shared` | Types, validation schemas, map and metro data, fare and timetable rules, simulation helpers shared by server and browser |
| `apps/api` | Hono server: routes, session and roles, transactions, migrations, the simulator loop |
| `apps/web` | React app: pages, components, the animated city map; built into static files the API serves |
| `scripts`, `tools` | start, backup and restore scripts; local development helpers |

### Data flow: sensor data

1. The simulator writes one reading per source and metric on a fixed interval
   grid (`SIM_INTERVAL_MS`, default 10 seconds). Missed intervals are backfilled
   after a restart or a database outage, and no interval is written twice.
2. Each reading lands in the `readings` hypertable; the newest value per source
   and metric is kept in `latest_readings`.
3. If a reading is above a threshold from the settings row, the simulator
   inserts an alert and announces it on a database notification channel.
4. The live event stream (`/api/live`) forwards those announcements to connected
   browsers as server-sent events, together with a fresh snapshot of the
   latest readings every 15 seconds.

### Data flow: train data

1. The timetable is computed in shared code: departures per station, journeys
   between two stations (one or two legs), and the fare for a journey.
2. Buying a ticket writes the ticket row, one leg row per train, and takes a
   place on the guarded per-train counter (`train_places`).
3. Gate passages write `gate_events`; entries and exits drive the flow
   statistics, and ticket sales drive the revenue figures.

### Sequence: sign in

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as App (Hono)
  participant D as Database
  B->>A: POST /api/auth/login {username, password}
  A->>D: count recent failed sign-ins for name and address
  alt too many failures
    A-->>B: 429 Too many failed sign-ins
  end
  A->>D: select user by username
  A->>A: verify scrypt password hash
  alt wrong credentials
    A->>D: record failed sign-in
    A-->>B: 401 Wrong username or password
  end
  A->>D: insert session row (id, user, expiry 7 days, ip, user agent)
  A->>D: insert audit log entry "login"
  A-->>B: 200 {user} + session cookie (HttpOnly, SameSite=Strict, Secure)
```

### Sequence: buying a ticket

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as App (Hono)
  participant D as Database
  B->>A: POST /api/tickets {from, to, trainIds, requestId}
  A->>D: select ticket by request id and user
  alt this request already bought a ticket
    A-->>B: 200 with that same ticket
  end
  A->>A: check journey exists and first train has not departed
  loop at most 3 attempts (random ticket code clash)
    A->>D: BEGIN
    loop each train id in ascending order
      A->>D: UPDATE train_places SET sold = sold + 1 WHERE sold < cap RETURNING
      alt no row returned
        A-->>B: 409 Train is sold out (transaction rolled back)
      end
    end
    A->>D: UPDATE wallets SET balance = balance - amount WHERE balance >= amount RETURNING
    alt no row returned
      A-->>B: 409 Not enough money (transaction rolled back)
    end
    A->>D: INSERT ticket (unique request id), legs, wallet entry
    A->>D: COMMIT
  end
  A-->>B: 201 {ticket, balance}
```

### Sequence: buying a resale ticket

```mermaid
sequenceDiagram
  participant B as Buyer
  participant A as App (Hono)
  participant D as Database
  B->>A: POST /api/offers/:id/buy
  A->>D: select the offered ticket (not anonymous)
  alt own offer or no longer offered
    A-->>B: 409 Offer is no longer available
  end
  A->>D: BEGIN
  A->>D: UPDATE tickets SET user_id = buyer, status = 'valid', code = new WHERE status = 'offered' RETURNING
  alt no row returned
    A-->>B: 409 Offer is no longer available (rolled back)
  end
  A->>D: debit buyer wallet (guards balance >= amount), credit seller wallet
  A->>D: insert wallet entries for both
  A->>D: COMMIT
  A-->>B: 200 {ticket, balance}
```

## Future architecture — PLANNED, not built

The deployment stays on Docker Compose; the phases below add processes and
capacity, not a different orchestrator. Each phase has its own picture.

### Phase 2 — live data

![Phase 2 — live data](diagrams/phase-2-live-data.svg)

Real data sources sit behind adapters: official timetable feeds, open city
sensor feeds and partner data. The simulator becomes one adapter among many,
so the same app can run on simulated or real numbers without code changes.

### Phase 3 — scale

![Phase 3 — scale](diagrams/phase-3-scale.svg)

A read replica serves the heavy read endpoints (readings, flow, revenue). A
message queue carries incoming readings away from the request path, and several
app instances behind a load balancer share the writes. Monitoring of endpoints
and queries arrives with this phase.

### Phase 4 — city platform

![Phase 4 — city platform](diagrams/phase-4-city-platform.svg)

The twin becomes a city platform: open city data sources, partner feeds and a
public read-only view of the city's live state.

### Overall future

![Overall future](diagrams/overall-future.svg)

Object storage for backups replaces the local backups volume, and the complete
set of phases above runs together.

### What changes, why and when

| Phase | What changes | Why | When |
|---|---|---|---|
| 1 — today (built) | One app container, one database, simulator writes directly | The demo must be simple to run and honest about being simulated | Now |
| 2 — live data | Real data sources behind adapters | Real numbers without rewriting the app | When the first real feed is connected |
| 3 — scale | Read replica, message queue, app instances behind a load balancer, monitoring | One writer and one database stop being enough as history and traffic grow | When a single instance misses the 500 ms target at 20 concurrent users |
| 4 — city platform | Open city data sources and a public read-only view | The twin becomes a city platform | After the scale phase holds |
| Overall future | Object storage for backups; all phases together | Backups must survive the machine; the full platform is the goal | Last, together with monitoring |