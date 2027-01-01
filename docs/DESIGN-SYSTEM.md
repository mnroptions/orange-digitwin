# Design system — Orange DigiTwin

The rules the interface is built on, taken from the code itself: every value below is what
`apps/web/src` actually uses (`index.css`, `components/ui/*`, `components/layout/*`).
`docs/DESIGN.md` holds the product-level decisions; this file is the reference for the
tokens, scale and components.

## Purpose

A calm control room for a simulated city: a living map of Nagpur with its metro.
Dense but quiet data, one consistent component set, no template look. The design language
is **flat with subtle depth** — 1px borders, soft surfaces, almost no shadows, crisp
type. Motion is functional (trains move, numbers tick), never decorative.

## Colour

The brand is the city: warm paper and a warm ink, with the orange of Nagpur
(`#c2410c`) as the single lead colour. Aqua appears nowhere in the chrome; `line-orange`
and `line-aqua` are reserved for the two metro lines.

Tokens are CSS custom properties in `:root` / `.dark` (`index.css`), mapped into Tailwind 4
with `@theme inline` (`--color-*`), so `bg-surface`, `text-ink-soft`, `border-border` … exist
as utilities. Dark mode is class-based: `.dark` on `<html>`, set by the colour-mode module.

| Token | Light | Dark | Role | Contrast notes |
|---|---|---|---|---|
| `bg` | `#f5f1e9` | `#16110d` | page background | — |
| `surface` | `#fffdfa` | `#1f1913` | cards, panels | — |
| `surface-2` | `#ece5d9` | `#2a221a` | insets, disabled fills, slider tracks, skeleton rows | — |
| `ink` | `#241a12` | `#f2ece2` | primary text | ≥ 12:1 on `surface` both modes |
| `ink-deep` | `#241a12` | `#241a12` | scrims and map strokes; never flips with the mode | — |
| `ink-soft` | `#57504a` | `#b9aea0` | secondary text | ≥ 4.5:1 on `surface` both modes |
| `ink-faint` | `#6b625a` | `#948a7c` | captions, units, kickers | ≥ 4.5:1 on `surface` both modes |
| `border` | `#e0d8cb` | `#372e25` | 1px borders | — |
| `border-strong` | `#c4b9a9` | `#4b4034` | emphasised borders, input borders | — |
| `accent` | `#c2410c` | `#c2410c` | primary buttons, active nav, focus ring | white on accent ≈ 5.2:1 |
| `accent-strong` | `#9a3412` | `#9a3412` | hover state of primary | — |
| `accent-soft` | `#f6e3d4` | `#38221a` | selected chips, soft fills | `accent-text` on it ≈ 5.5:1 / 5.6:1 |
| `accent-text` | `#9a3412` | `#fb923c` | link text on soft surfaces | ≥ 4.5:1 both modes |
| `on-accent` | `#ffffff` | `#ffffff` | text on accent fills | ≈ 5.2:1 on `accent` |
| `focus` | `#c2410c` | `#fb923c` | focus ring colour | — |
| `success` / `success-soft` | `#14713a` / `#e2f1e6` | `#4ade80` / `#12291d` | ok, acknowledged | — |
| `warning` / `warning-soft` | `#a94e07` / `#f8e9d7` | `#fbbf24` / `#33270c` | limits, the `Simulated data` badge | — |
| `danger` / `danger-soft` | `#b91c1c` / `#f8e2dc` | `#f87171` / `#3a1a1a` | errors, refused, over-limit | — |
| `line-orange` | `#f97316` | `#f97316` | Orange Line only | data colour, never chrome |
| `line-aqua` | `#06b6d4` | `#06b6d4` | Aqua Line only | data colour, never chrome |
| `water` | `#a8cbe8` | `#2a4d75` | the map's water | — |
| `area` | `#e8e9d6` | `#1f2519` | the map's city area | — |

`color-scheme` is set per mode (`light` / `dark`) so form controls and scrollbars follow.
The night veil over the 2D map basemap is `--map-night-veil`: 0.42 light, 0.16 dark.

## Type

System font stack only (no web fonts): `ui-sans-serif, system-ui, -apple-system, "Segoe UI",
Roboto, "Helvetica Neue", Arial, "Noto Sans", "Noto Sans Devanagari", sans-serif` — the
Devanagari fallback renders Marathi names. Body: 16px / 1.55, antialiased.

| Step | Class | Size | Used for |
|---|---|---|---|
| Kicker | `.kicker` | 11px, 700, uppercase, 0.16em, `ink-faint` | small caps labels over sections |
| Caption | `text-xs` | 12px | badges, footnotes, chart ticks |
| Small | `text-sm` | 14px | rows, buttons, secondary copy |
| Body | `text-base` | 16px | running text |
| Page title | `text-xl` → `md:text-2xl` | 20 → 24px | `PageHeader` h1 |
| Section title | `text-2xl` | 24px | landing section h2, card figures md |
| Stat figure | `text-2xl` → `md:text-3xl` | 24 → 30px | `Stat` values |
| Hero | `text-4xl` → `sm:text-5xl` → `md:text-6xl`, leading 1.05 | 40 → 60px | landing h1 |

Headings carry `.display`: weight 800, letter-spacing -0.025em, `text-wrap: balance`.
Numbers that tick carry `.tnum`: `font-variant-numeric: tabular-nums`, so digits never jitter.

## Spacing, corners, shadows

- 4px grid (Tailwind defaults). Page gutters: `px-4` (16px) on phones, `md:px-6` (24px) on
  desktop; content column `max-w-6xl` (1152px); `pt-4 pb-24` on phones (clears the bottom
  nav), `md:pt-6 md:pb-6` on desktop.
- Cards and tiles: `rounded-xl` (12px), 1px `border`, padding `p-4 md:p-5`.
- Controls and inputs: `rounded-lg` (8px). Pills, bars, dots, chips: `rounded-full`.
- Shadows: cards and tiles have **none** — borders only. `shadow-sm` is reserved for
  floating overlays over the map and 3D city (panels, chips, legend); `shadow-lg` only for
  the floating update notice. The slider thumb carries `0 1px 3px rgb(0 0 0 / 0.3)`.

## Icons

lucide-react, stroke-based, sized by class or `size` prop (11px inline in list rows, 16–18px
in nav, 36px in `NoAccess`). Every icon is decorative (`aria-hidden`) next to a text label
or carries an `aria-label` on its button. `MetricIcon` maps a metric to its icon:
passengers → `Users`, power → `Zap`, pm25 → `Wind`, traffic → `Car`, anything else → `Bell`.
Nav icons: `LayoutDashboard`, `Map`, `Box`, `TrainFront`, `Tickets`, `Waves`, `Bell`,
`Settings`, `Coins`, `ShieldCheck`; `LogOut` signs out, `Wallet` shows the balance chip.

## Motion

Ambient motion is transform/opacity only and every animation has a
`prefers-reduced-motion: reduce` branch that stops it:

| Class | Motion | Reduced motion |
|---|---|---|
| `.train-run` | hero train sweep, 16s linear, starts at 37.5% of the sweep | static at 37.5% |
| `.cloud-drift` / `.star-twinkle` | sky drift / twinkle, 52s / 3.6s | static |
| `.bird-drift` | hero birds, 9s alternate | static |
| `.reveal` | section fade + 14px rise, 0.5s ease | shown immediately (also `@media print`) |
| `.strip-train` | 0.5s linear transform between 500 ms updates | no transition |
| `.arrival-pulse` | 1.8s pulse ring at a stopped station | static ring |
| `.flow-stream` | 1.6s dash offset along a path; `.flow-paused` pauses | static dashes |
| `.ticket-in`, `.ticket-tap`, `.ticket-shine`, `.refuse-shake` | ticket gate choreography | static |
| `.sheet-up` | phone "More" sheet rise, 160ms | no animation |
| `.demo-gate-panel` | 0.9s gate panel slide | no transition |

Live train movement (dashboard strip, map, demo map) is written through refs with `requestAnimationFrame`,
never a 60 fps React re-render.

## Components

- **Button** (`components/ui/Button.tsx`) — variants `primary` (accent fill, white text),
  `secondary` (surface + strong border), `ghost`, `danger` (danger-soft fill); sizes
  `sm` (44px tall on phones, 36px from `md`) and `md` (44px). States: hover darkens the
  fill or tints the surface; `disabled` fills `surface-2` with `ink-soft` text and a
  not-allowed cursor; focus shows the 2px accent ring.
  `<Button type="submit" disabled={busy}>Sign in</Button>`
- **Badge** (`Badge.tsx`) — pill, `rounded-full`, tones `neutral`, `accent`, `sim`,
  `success`, `warning`, `danger`. `SimBadge` is the `sim`-tone `Simulated data` chip: once
  in the shell (sidebar row on desktop, top bar on phones), never beside page titles.
  `<Badge tone="danger">Open</Badge>`
- **Card / PageHeader** (`Card.tsx`) — bordered `surface` panel with an optional title and
  actions row; `PageHeader` is the title + subtitle + actions row at the top of every page.
  `<Card title="Busiest stations" actions={<Link …>All stations</Link>}>…</Card>`
- **TextField / SelectField** (`Field.tsx`) — visible label above the control, `h-11`
  control, error text below with `role="alert"`, `aria-invalid` and `aria-describedby` wired.
  `<TextField label="Username" id="username" error={error} />`
- **Stat** (`Stat.tsx`) — label, tabular figure, unit, footnote and a bottom-pinned
  `Sparkline`, so tiles of different text heights keep equal baselines.
  `<Stat label="Trains running" value={14} spark={series} icon={<TrainFront />} />`
- **Sparkline** (`Sparkline.tsx`) — 100×24 viewBox, non-scaling 1.5px stroke, area fill
  fading to transparent at the bottom; returns null below two points.
- **TrendChart** (`TrendChart.tsx`) — recharts area chart themed by tokens; the y axis
  carries the unit, the x axis the time or day, and a text summary for screen readers
  (`role="img"` + `aria-label`).
- **Meter** (`Meter.tsx`) — value against its limit; fill eases over 500ms and turns
  danger only past the limit, with a tick marking the limit.
- **LineDot / LineBadges** (`LineBadge.tsx`) — line-coloured dot and `Orange Line` /
  `Aqua Line` chips matching map colours.
- **AsyncSection + States** (`AsyncSection.tsx`, `States.tsx`) — wraps a query: loading
  skeleton rows (`role="status"`, staggered pulse), empty state (dashed border, title,
  optional action), error card with a Retry button.
  `<AsyncSection query={q}>{(data) => <ul>…</ul>}</AsyncSection>`
- **Reveal** (`Reveal.tsx`) — fades a block in when it scrolls into view; shows content
  immediately without IntersectionObserver, and CSS keeps it static under reduced motion
  and in print.
- **SkipLink** (`layout/SkipLink.tsx`) — off-screen until focused, then a pill at the
  top-left jumping to `#main`.
- **NoAccess** (`NoAccess.tsx`) — role gate: shield icon, one line of explanation, back link.

## Accessibility

- Skip link, visible `:focus-visible` ring (2px `focus`, 2px offset) on every control,
  including SVG map stations and trains.
- Every input has a visible label; errors render `role="alert"` and are linked with
  `aria-describedby`. Icon-only buttons carry `aria-label`.
- Lists have loading, empty and error states; live regions use `role="status"` / `role="alert"`.
- Colour is never the only signal: lines carry name text, meters carry numbers, status
  chips carry words.
- Marathi text carries `lang="mr"`; all times are India time (`formatIndiaTime`).
- Contrast: `ink-soft` and `ink-faint` exceed 4.5:1 on their surfaces in both modes;
  white on `accent` ≈ 5.2:1.
- All ambient animation stops under `prefers-reduced-motion: reduce`.

## Phone rules

- Top bar: logo + name, the `Simulated data` chip, wallet chip, sign out — one row.
- Bottom navigation: Dashboard, Map, Stations, Tickets, More (a rising sheet holds the rest);
  content keeps `pb-24` so nothing hides behind it.
- Touch targets ≥ 44px (`h-11` buttons, `py-2` nav items).
- Chip rows scroll sideways with a soft fade at the right edge (`.chip-scroll` mask).
- The hero uses a narrow viewBox so the train and the Zero Mile pillar stay in frame;
  birds hide below `md`; the demo cards stack in one column.
- No horizontal scroll from 375px up.