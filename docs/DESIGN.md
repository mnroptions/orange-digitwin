# Design — Orange DigiTwin

Decisions made with the `ui-ux-pro-max` skill (design-system search for "control room dashboard metro transit operations dark light", plus focused searches for dark-mode color, mobile navigation, landing structure and accessible forms). These rules govern the whole app; later stages extend them.

## Product character

A **calm control room**: a living map of Nagpur with its metro. Dense but quiet data, one consistent component set, no template look. The design language is **flat with subtle depth**: 1px borders, soft surfaces, almost no shadows, crisp typography. Motion is functional (trains move, numbers tick) never decorative.

## Color

**The brand is the city.** The interface runs on a warm paper-and-ink palette — cream backgrounds, warm brown-black text, and a **burnt orange accent** (`#c2410c`) for every interactive element: buttons, the active nav item, links, focus rings. Blue appears nowhere in the interface. The two line colors stay data colors: `#f97316` and `#06b6d4` are reserved for the Orange and Aqua lines (map, charts, badges about a line), never for chrome.

### Tokens (CSS custom properties, `--color-*` mapped into Tailwind 4 `@theme inline`)

| Token | Light | Dark | Role |
|---|---|---|---|
| `bg` | `#f5f1e9` | `#16110d` | page background |
| `surface` | `#fffdfa` | `#1f1913` | cards, panels |
| `surface-2` | `#ece5d9` | `#2a221a` | insets, table stripes, hover, disabled fills |
| `ink` | `#241a12` | `#f2ece2` | primary text |
| `ink-deep` | `#241a12` | `#241a12` | scrims over images — never flips with the mode |
| `ink-soft` | `#57504a` | `#b9aea0` | secondary text (≥ 4.5:1 both modes) |
| `ink-faint` | `#6b625a` | `#948a7c` | captions, units, kicker labels (≥ 4.5:1 both modes) |
| `border` | `#e0d8cb` | `#372e25` | 1px borders |
| `border-strong` | `#c4b9a9` | `#4b4034` | emphasized borders |
| `accent` | `#c2410c` | `#c2410c` | primary buttons, active nav item, focus ring |
| `accent-strong` | `#9a3412` | `#9a3412` | hover state |
| `accent-soft` | `#f6e3d4` | `#38221a` | selected chips, soft fills |
| `accent-text` | `#9a3412` | `#fb923c` | link text on soft surfaces (≥ 4.5:1 both modes) |
| `on-accent` | `#ffffff` | `#ffffff` | text on accent fills |
| `success` | `#14713a` | `#4ade80` | acknowledged / ok |
| `warning` | `#a94e07` | `#fbbf24` | alerts about limits |
| `danger` | `#b91c1c` | `#f87171` | errors, refused |
| `line-orange` | `#f97316` | `#f97316` | Orange Line only |
| `line-aqua` | `#06b6d4` | `#06b6d4` | Aqua Line only |

Contrast was checked against WCAG AA: white on `#c2410c` ≈ 5.2:1; `accent-text` `#9a3412` on `#f6e3d4` ≈ 5.5:1 (light) and `#fb923c` on `#38221a` ≈ 5.6:1 (dark); `ink-soft` and `ink-faint` both exceed 4.5:1 on their surfaces in both modes. The dark palette is a warm ink room — brown-black surfaces with light warm text — not a navy tech dashboard.

`color-scheme: light dark` is set per mode so form controls and scrollbars follow.

## Typography

System font stack only (no internet fonts): `ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`, with a Devanagari fallback for Marathi names.

Scale (rem): caption 0.75 (12 px, `ink-faint`), small 0.8125 (13 px), body 0.875–1 (14–16 px), stat 1.75, h2 1.25, h1 2 (32 px) / 2.375 on the landing hero. Headings use the `.display` class — weight 800, letter-spacing -0.025em, `text-wrap: balance` — with `.kicker` small-caps labels above; body line-height 1.5–1.6. **Numbers use `font-variant-numeric: tabular-nums`** so live values do not jitter.

## Spacing & shape

4 px grid (Tailwind defaults). Cards: 12 px radius (`rounded-xl`), 1 px `border`, 16–20 px padding. Page gutters: 16 px on phones, 24–32 px on desktop. Touch targets ≥ 44 px on phones. Layout: fixed sidebar (240 px) + content on desktop; top bar + bottom navigation (7 items: Dashboard, Map, Stations, Tickets, Flow, Alerts, Settings; role-gated Revenue and Admin appear above them) on phones. No horizontal scrolling from 375 px up.

## Components

- **Button**: `primary` (accent fill), `secondary` (surface + border), `ghost`, `danger`; sizes `sm`/`md`; visible focus ring; disabled state fills with `surface-2` and `ink-faint` text (never a washed-out opacity).
- **Badge**: small pill for status and the `Simulated data` badge (amber-tinted, never confused with line colors).
- **Card**: titled panel for dashboard sections.
- **Field**: label above input (never placeholder-only), error text below, `aria` wiring.
- **Stat tile**: label, big tabular number, unit, optional trend note.
- **State views**: every list has loading (skeleton rows), empty (icon + one-line explanation) and error (message + retry) variants.

## Motion

Trains move with `requestAnimationFrame` writing `transform` through refs (never React re-render at 60 fps). The landing hero train animates with CSS. `prefers-reduced-motion: reduce`: the hero train is static and map trains jump to their new place every 5 s. Transitions are 150–200 ms ease; nothing else moves by itself.

## 3D city & map surface

The night city is never black: deep blue sky with a horizon glow, moonlight, warm lit windows (a second instanced mesh), street-light strings along the roads, glowing line colours on the viaducts and lit stations. Day reads warm and hazy: pale sage ground, green parks, soft shadows, distant fog. Light interpolates piecewise-linearly over the 24 hours (`daylightAt`), with separate day/night palettes per colour scheme. Overlays floating over the map and city (pan hint, closed-service notice, replay chip) are slim surface chips; the hint says scroll or pinch depending on viewport and hides on the first touch or wheel so it never lingers.

## Navigation & accessibility

Sidebar on desktop, bottom nav on phones (icons + labels, role-gated items hidden). Signed-in name and `Sign out` in the frame; colour mode (light/dark/system) selectable in the frame and in Settings, stored in `localStorage`. Everything reachable and operable by keyboard with a visible focus ring. Icon-only buttons carry `aria-label`. Times are always shown in India time.

## Landing page

Hero: a full-width **living SVG scene of Nagpur** — the day/night palette follows India time, a metro train moves on the viaduct, and the skyline includes Zero Mile stone, the Deekshabhoomi dome, Futala lake and orange trees. A scrim keeps the headline readable over the scene; a replay chip appears at night (service closed) and shows the 09:00 replay with a `Go live` button, driven by the shared `useReplayTime` hook and `?at=` param. Below the hero: live numbers, a small live map with the OSM credit, role capabilities, then the footer. `Sign in` link in the header. The `Simulated data` badge and the exact footer sentence appear on every page.
## Stage 9 — tickets, wallet, flow, revenue, admin, about

- **Ticket cards**: one card per ticket — status badge (valid/inside/offered/refunded/used with the app's semantic tones), From → To in English, every leg with its line colour dot, train id, departure/arrival times in IST, amount in ₹, the code as a QR pattern drawn as SVG (`uqr` renderSVG, dark modules on a light surface so it reads in both colour modes) plus the word `Simulation`. Actions per status: `Refund` and `Offer for resale` on valid tickets, `Take back` on offered ones, `Enter`/`Exit` gate buttons on the ticket's own boundary stations.
- **Buying on a phone**: two selects (`From`, `To`) with a swap button between them, then the next five journeys as compact rows (legs, times, ₹ amount, free places) with a `Buy` button. Every mutating button is disabled while its request is in flight and guarded by a ref, so a double click can never pay twice; the same `requestId` is reused for a retry after a network failure, so a retry never pays twice either.
- **Wallet**: balance stat, four top-up buttons (50/100/200/500), and a movements table (time, kind, amount, ticket). 
- **Flow page**: the show piece — the city map with both lines, station nodes sized by entries + exits, and the twenty strongest pairs drawn as curved streams whose width and opacity scale with the count. Streams animate with a dash pattern (`stroke-dashoffset`), paused by a `Pause` button and frozen entirely under `prefers-reduced-motion: reduce` (static streams remain fully readable). A `Diagram` view lists the same data as bars plus a per-station entries/exits table; a per-train load section (operator/superadmin only) shows sold/places per train.
- **Revenue**: operator/superadmin only (passengers see `No access`): total/sold/refunded stats, an hourly area chart, per-station bars and a per-train table.
- **Admin**: superadmin only: accounts table with create-guest (role select) and delete, a one-time password panel shown once after creation, the audit log, and `Reset demo data` behind an inline two-step confirmation.
- **About**: public page — what is simulated, the sources and licences table from `data/SOURCES.md`, and the two logos (`Maha Metro Nagpur`, `Nagpur Municipal Corporation`) only there, with their licence notes.
