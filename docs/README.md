# Orange DigiTwin documentation

A digital twin of the city of Nagpur and its metro: a living map with trains,
stations, sensor readings and a ticket office that works like the real thing,
down to fare rules, gate passages and ticket resale. Every number you see is
**simulated** for this demo; the app says so with a *Simulated data* badge and
the footer note *"Simulation. Not an official service of Maha Metro or the city."*

This page is the index of the documentation. Start here, then follow the links.

## The app, page by page

| Page | Path | What you see | Who |
|---|---|---|---|
| Landing | `/` | What the app is, the live city pulse and how to sign in | everyone |
| Sign in | `/login` | The sign-in form for the three roles | everyone |
| Dashboard | `/dashboard` | Today's ticket figures with hourly trends, the live pulse, alert counts | signed in |
| Map | `/map` | The city map with metro lines, stations and the latest readings | signed in |
| City | `/city` | The 3D city view with moving trains and passenger streams | signed in |
| Stations | `/stations`, `/stations/:id` | Every station with Marathi names, readings and the next departures | signed in |
| Tickets | `/tickets` | Buy a journey, see the ticket with its QR code, refund, offer for resale | signed in |
| Wallet | `/wallet` | Balance, top-up and the full entry history | signed in |
| Flow | `/flow` | The animated map of passenger dots between stations, entries and exits per hour | signed in |
| Alerts | `/alerts` | Readings above the limits, with notes | signed in |
| Revenue | `/revenue` | Fare totals per station, per train and per hour | operator, super admin |
| Admin | `/admin` | Guest accounts, the audit log and the demo reset | super admin |
| Settings | `/settings` | Alert thresholds and the per-train place cap | signed in; operators and super admins change them |
| About | `/about` | Where the map data and logos come from, with licences | everyone |

## These documents

| Document | What is in it |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | The current architecture and the planned phases, with diagrams |
| [SYSTEM-DESIGN.md](SYSTEM-DESIGN.md) | Requirements, limits, decisions and their reasons, consistency, speed, faults |
| [DATABASE.md](DATABASE.md) | Tables, the entity-relationship diagram, hypertables, retention and indexes |
| [API.md](API.md) | Every route: method, path, role, input, output and errors |
| [OPERATIONS.md](OPERATIONS.md) | Starting, updating, backing up, restoring and troubleshooting |
| [USER-GUIDE.md](USER-GUIDE.md) | How passengers, operators and super admins use the app |

## The plan in pictures

The pictures show where the design goes after today. Phase 1 is what runs now;
the later phases are planned and not built yet. The full story is in
[ARCHITECTURE.md](ARCHITECTURE.md).

[Phase 1 — today](diagrams/phase-1-today.svg):
![Phase 1 — today](diagrams/phase-1-today.svg)

[Phase 2 — live data](diagrams/phase-2-live-data.svg):
![Phase 2 — live data](diagrams/phase-2-live-data.svg)

[Phase 3 — scale](diagrams/phase-3-scale.svg):
![Phase 3 — scale](diagrams/phase-3-scale.svg)

[Phase 4 — city platform](diagrams/phase-4-city-platform.svg):
![Phase 4 — city platform](diagrams/phase-4-city-platform.svg)

[Overall future](diagrams/overall-future.svg):
![Overall future](diagrams/overall-future.svg)

## Roles

| Role | Can do |
|---|---|
| Passenger | Buy and refund tickets, top up the wallet, pass gates with own tickets, offer and buy resale tickets |
| Operator | Everything a passenger can, plus see revenue, change thresholds and acknowledge alerts |
| Super admin | Everything an operator can, plus guest accounts, the audit log and the demo reset |

Demo accounts for trying the app: `demouser` / `demouser`, `demoadmin` /
`demoadmin`, `superadmin` / `superadmin`.