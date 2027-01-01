# API — Orange DigiTwin

Every route below lives under the same server that serves the web app.
Conventions first, then the full table.

## Conventions

- **Errors** are always JSON: `{ "error": "<message>" }`, with the status code.
- **Authentication**: every `/api` route except `/api/health` and `/api/auth/login`
  requires a valid session cookie (401 otherwise).
- **Roles**: `passenger` = any signed-in user, `operator` = operator or super admin,
  `superadmin` = super admin only.
- **Bodies**: JSON, at most 16 KB (413 otherwise); validation failures answer 400.
- **Times**: ISO 8601 with the India timezone offset (`+05:30`).
- **Caching**: API responses are never cached; hashed build assets are.
- **Live updates**: `/api/live` is a server-sent events stream.

## Routes

| Method | Path | Role | Input | Output | Errors |
|---|---|---|---|---|---|
| GET | `/api/health` | public | — | `{ ok: true }` | 503 database not reachable |
| POST | `/api/auth/login` | public | `{ username, password }` | `{ user: { username, role } }` + session cookie | 400 invalid, 401 wrong credentials, 429 too many failed attempts |
| POST | `/api/auth/logout` | signed in | — | 204, cookies cleared | — |
| GET | `/api/auth/me` | signed in | — | `{ user: { username, role } }` | 401 |
| GET | `/api/stations` | signed in | optional `?at=<iso>` for replay | `{ stations: [{ id, name, nameMr, lines, x, y, interchange, passengers, power_kw }] }` | 400 invalid `at` |
| GET | `/api/stations/:id` | signed in | — | `{ station, departures }` | 404 unknown station |
| GET | `/api/sites` | signed in | — | `{ sites: [{ id, name, x, y, pm25, traffic }] }` | — |
| GET | `/api/readings` | signed in | `?source&metric=passengers\|power_kw\|pm25\|traffic&bucket=raw\|hour\|day&from?&to?` | `{ points: [{ t, v }] }`, at most 5000 points | 400 unknown source, metric not for source, invalid dates |
| GET | `/api/trains` | signed in | optional `?at=<iso>` | `{ at, trains: [{ id, line, direction, km, x, y, status, stationId, nextStationId, nextArrival }] }` | 400 invalid `at` |
| GET | `/api/fare` | signed in | `?from&to` | `{ km, amount, legs }` | 400 same station or unknown station |
| GET | `/api/journeys` | signed in | `?from&to&at?` | `{ journeys: [{ legs: [{ trainId, line, from, to, departs, arrives }], amount, left }] }` | 400 invalid dates |
| POST | `/api/tickets` | signed in | `{ from, to, trainIds[1..2], requestId }` | 201 `{ ticket, balance }`; 200 with the same ticket if this `requestId` already bought one | 400 invalid, 409 no such journey, train has departed, train is sold out, not enough money, request id used by another purchase |
| GET | `/api/tickets` | signed in | — | `{ tickets: [{ id, from, to, amount, status, code, boughtAt, legs }] }`, newest 100 | — |
| POST | `/api/tickets/:id/refund` | signed in | — | `{ ticket, balance }` | 400 invalid id, 404 not found, 409 refund not possible |
| POST | `/api/tickets/:id/offer` | signed in | — | `{ ticket }` with status `offered` | 400, 404, 409 not a valid ticket |
| DELETE | `/api/tickets/:id/offer` | signed in | — | `{ ticket }` back to `valid` | 400, 404, 409 not offered |
| GET | `/api/offers` | signed in | — | `{ offers: [{ id, from, to, legs, amount, mine, anonymous }] }`, newest 100 | — |
| POST | `/api/offers/:id/buy` | signed in | — | `{ ticket, balance }` | 404 offer not found, 409 own offer, offer no longer available, not enough money |
| GET | `/api/wallet` | signed in | — | `{ balance, entries: [{ time, amount, kind, ticketId }] }` | — |
| POST | `/api/wallet/topup` | signed in | `{ amount: 50\|100\|200\|500 }` | `{ balance }` | 400 invalid amount, 409 wallet is full |
| POST | `/api/gates` | signed in | `{ code, stationId, direction: enter\|exit }` | `{ ticket }` with the new status | 404 ticket not found, 409 wrong station or refused (already entered, used, offered, refunded, not entered) |
| GET | `/api/flow` | signed in | `?hours=1..168&hour=0..23?` | `{ stations, pairs, trains, byHour }` | 400 invalid window |
| GET | `/api/market` | signed in | — | `{ trades: [{ from, to, amount, at }], history: [{ hour, trades, avg }] }` | — |
| GET | `/api/stats` | signed in | — | `{ today: { sold, amount, refunded }, series: { passengers, tickets, alerts, pm25, power } }` | — |
| GET | `/api/events` | signed in | `?limit=1..30` | `{ events: [{ kind: gate\|ticket\|alert, at, stationId, stationName, direction, fromName, toName, amount, metric, value }] }` | 400 invalid limit |
| GET | `/api/alerts` | signed in | optional `?status=open\|acknowledged` | `{ alerts: [{ id, sourceId, sourceName, metric, value, limit, createdAt, acknowledgedAt, acknowledgedBy, note }] }` | 400 invalid status |
| POST | `/api/alerts/:id/ack` | operator, superadmin | `{ note?: checked\|cleared\|team_sent\|false_alarm }` | `{ alert }` | 400 invalid id, 404 not found, 409 already acknowledged |
| GET | `/api/settings` | signed in | — | `{ settings: { passengersHigh, powerHigh, pm25High, trafficHigh, ticketsPerTrain } }` | — |
| PATCH | `/api/settings` | operator, superadmin | partial `{ passengersHigh?, powerHigh?, pm25High?, trafficHigh?, ticketsPerTrain? }` | `{ settings }` | 400 no fields to change or invalid values |
| GET | `/api/revenue` | operator, superadmin | `?hours=1..168` | `{ total, sold, refunded, byStation, byTrain, byHour }` | 400 invalid window |
| GET | `/api/admin/users` | superadmin | — | `{ users: [{ id, username, role, demo }] }` | — |
| POST | `/api/admin/users` | superadmin | `{ role: passenger\|operator }` | 201 `{ user, password }` (guest account with generated password) | 409 guest limit reached |
| DELETE | `/api/admin/users/:id` | superadmin | — | 204 | 400 invalid id, 404 not found, 409 demo account |
| GET | `/api/admin/audit` | superadmin | — | `{ entries: [{ time, username, action, target }] }`, newest 200 | — |
| POST | `/api/admin/reset` | superadmin | — | 202 `{ ok: true, status: "started" }` | 409 reset ran too recently |
| GET | `/api/live` | signed in | — | SSE stream: `readings` event every 15 s with `{ at, values }`, `alert` event on each new alert, comment pings between | — |

## Other statuses

| Status | When |
|---|---|
| 403 | role not allowed, or a changing request from a foreign origin |
| 405 | method not allowed on a known path |
| 413 | request body over 16 KB |
| 429 | too many failed sign-ins for this username and address |
| 500 | unexpected server error, JSON `{ error }` only, never a stack trace |