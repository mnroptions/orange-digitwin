# User guide — Orange DigiTwin

Who this is for: passengers, operators and super admins of the demo metro digital twin.
All data is simulated; the app says so itself and is not an official service.

## Everyone

- **Sign in**: open the app, use the username and password from your operator or
  super admin. The session stays signed in for 7 days on that browser.
- **Start page** (`/`): the public face of the app — a short introduction and the
  sign-in box.
- **Dashboard** (`/dashboard`): today's numbers — passengers moved, tickets sold,
  alerts, air quality and power — with live charts.
- **Map** (`/map`): the station map with the current readings at every station.
- **City** (`/city`): a 3D view of the metro city with trains moving along their lines.
- **About** (`/about`): what the demo is and how the data is simulated.

## Passengers

### Buy a ticket

1. Open **Tickets** (`/tickets`).
2. Pick **from** and **to** stations, or tap one of the quick journey chips — each
   chip shows fare, travel time and number of stops as soon as both stations are chosen.
3. The summary bar shows the next departure, places left and a large **Buy now** button.
   You can pick up to two trains if your journey changes line.
4. After buying, the ticket appears immediately with its **QR code**, so you can show
   it at the gate without any further clicks.

### Your tickets

- The ticket list shows every ticket with status: valid, inside (you entered through
  a gate), used, offered (you listed it for resale) or refunded.
- **Refund**: any valid ticket can be refunded; the fare goes back to your wallet
  instantly.
- **Resale**: list a valid ticket as an offer. While offered it cannot be used again;
  canceling the offer returns it to valid. Other signed-in users see offers under
  **Tickets → Resale** and can buy one with a single tap — it is then issued to them
  with their own QR code.

### Wallet

- Open **Wallet** (`/wallet`) to see your balance and every entry (seed, top-up,
  ticket, refund, offer sale, offer buy).
- Top up with 50, 100, 200 or 500. The balance never exceeds 5,000.
- Buying a ticket takes the fare from the wallet in the same step; if the wallet
  cannot cover it, the purchase is refused and the message says why.

### Gates

- Gate machines are not part of this demo; the gate flow is simulated by the
  simulator. Your ticket's status changes when the simulated gate accepts it
  (enter → `inside`, exit → `used`).

### Passenger flow

- Open **Flow** (`/flow`): the map with moving passenger dots sits on top; the hour
  bars and the play button are in the slim bar below it. Dots follow the lines,
  their number shows the real passenger amount, and their colour shows the direction
  of travel. Scrub back up to 168 hours (a week) to see how the network moved.

### Alerts

- Open **Alerts** (`/alerts`) to see the alerts raised for your readings. Operators
  acknowledge them; passengers only read.

## Operators

Operators see everything a passenger sees, plus:

- **Revenue** (`/revenue`): totals, by station, by train and by hour, for the
  selected window (up to 168 hours).
- **Alerts**: acknowledge an alert with a note (checked, cleared, team sent, false
  alarm).
- **Settings** (`/settings`): change the alert thresholds — passengers high, power
  high, PM2.5 high, traffic high — and tickets per train. Changes take effect for
  new readings immediately.

## Super admin

Super admins see everything operators see, plus the **Admin** page (`/admin`):

- **Users**: the account list. Create guest accounts (up to 20) — a username,
  role and a generated password are shown once. Demo accounts cannot be deleted.
- **Audit log**: the newest entries of who did what (sign-ins, user changes,
  resets).
- **Demo reset**: wipes demo activity (tickets, gate events) and re-seeds. Refused if
  a reset ran in the last 10 minutes; one also runs automatically each night at
  03:00 India time.

## Tips

- Sign-in locks out for a short window after 10 failed attempts — wait, do not retry
  endlessly.
- Every page shows the simulation badge; all numbers are generated for the demo.
- If a page looks stale, a reload is almost always enough; the app reconnects to the
  live stream automatically.