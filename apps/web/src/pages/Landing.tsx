import { Fragment, Suspense, lazy, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Bell, Landmark, Radar, Shield, TrainFront, Users, type LucideIcon } from 'lucide-react'
import { getLines, getSites, getStations, trainsAt } from '@twin/shared'
import { Logo } from '../components/Logo'
import { CityScene, phaseForHour } from '../components/CityScene'
import { DepartureBoard } from '../components/DepartureBoard'
import { SeeItRunning } from '../components/demo/SeeItRunning'
import { Reveal } from '../components/ui/Reveal'
import { SimBadge } from '../components/ui/Badge'
import { SkipLink } from '../components/layout/SkipLink'
import { apiFetch, type ApiAlert, type ApiStation } from '../lib/api'
import { useAuth } from '../auth'
import { indiaMinuteOfDay } from '../lib/time'
import { useReplayTime } from '../lib/useReplayTime'
import { fmtNumber } from '../lib/format'

const MiniMap = lazy(() => import('../components/MiniMap').then((m) => ({ default: m.MiniMap })))

/** The map card sits below the fold, and its map-data chunk is heavy: keeping it out
 * of the eager bundle keeps first paint cheap on low-CPU machines. It mounts on the
 * next frame after the page mounts — not on scroll — so a capture taken right after
 * load still shows the full map (an IntersectionObserver gate would leave the card
 * empty in captures that never scroll). The aspect-ratio placeholder keeps the
 * layout from shifting while the chunk loads. */
function MiniMapCard() {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const id = requestAnimationFrame(() => setReady(true))
    return () => cancelAnimationFrame(id)
  }, [])

  return (
    <div className="aspect-[1090/1162] w-full">
      {ready ? (
        <Suspense fallback={null}>
          <MiniMap />
        </Suspense>
      ) : null}
    </div>
  )
}

const roles = [
  {
    title: 'Passenger',
    text: 'Watch both metro lines and the sensors of the city, buy tickets with a wallet and pass the gate.',
    Icon: Users,
  },
  {
    title: 'Operator',
    text: 'Everything a passenger sees, plus alerts with limits, gate control and revenue on every ticket.',
    Icon: Bell,
  },
  {
    title: 'Super admin',
    text: 'Everything, plus accounts, roles, the audit log and the demo reset.',
    Icon: Shield,
  },
]

const features = [
  {
    title: 'Trains',
    text: 'Both metro lines with trains that move along the real track, every ten minutes.',
    icon: (
      <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <rect x="4" y="3" width="16" height="14" rx="3" />
        <path d="M4 10h16M8 21l2-4M16 21l-2-4M9 14h.01M15 14h.01" />
      </svg>
    ),
  },
  {
    title: 'Sensors',
    text: 'Passenger counts, power, air quality and traffic from stations and sites across the city.',
    icon: (
      <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <path d="M3 17l5-5 4 4 8-8" />
        <path d="M15 8h5v5" />
      </svg>
    ),
  },
  {
    title: 'Tickets',
    text: 'Simulated ticketing: fares by distance, wallets, gates and resale — play money only.',
    icon: (
      <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <path d="M3 9V6a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v3a2 2 0 0 0 0 6v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a2 2 0 0 0 0-6z" />
        <path d="M12 7v10" strokeDasharray="2 2" />
      </svg>
    ),
  },
]

/** The hero clock: re-renders once a minute so day turns to night in place. */
function useSceneTick(): number {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 60_000)
    return () => window.clearInterval(id)
  }, [])
  return tick
}

/** Live numbers band: trains now, and either the public city summary or, when signed in,
 *  live passenger and alert counts. The station and alert APIs need a session, so without
 *  one the band shows what the city itself publishes — trains running now, stations on the
 *  two lines and sensor sites — instead of dashes. In replay mode the station figures follow
 *  the replayed clock, so the band never mixes two times. */
function LiveNumbers({ now, replaying }: { now: Date; replaying: boolean }) {
  const { user } = useAuth()
  const stationsQ = useQuery({
    queryKey: ['landing-stations', replaying ? 'replay' : 'live'],
    queryFn: () =>
      apiFetch<{ stations: ApiStation[] }>(
        replaying ? `/api/stations?at=${encodeURIComponent(now.toISOString())}` : '/api/stations',
      ),
    enabled: user !== null,
    refetchInterval: 15_000,
  })
  const alertsQ = useQuery({
    queryKey: ['landing-alerts'],
    queryFn: () => apiFetch<{ alerts: ApiAlert[] }>('/api/alerts?status=open'),
    enabled: user !== null,
    refetchInterval: 15_000,
  })

  const trains = trainsAt(now).length
  const passengers = stationsQ.data?.stations.reduce((sum, s) => sum + (s.passengers ?? 0), 0)
  const openAlerts = alertsQ.data?.alerts.length ?? null

  const stats: { label: string; value: string; Icon: LucideIcon }[] =
    user === null
      ? [
          { label: 'Trains running', value: String(trains), Icon: TrainFront },
          { label: 'Stations', value: String(getStations().length), Icon: Landmark },
          { label: 'Sensor sites', value: String(getSites().length), Icon: Radar },
        ]
      : [
          { label: 'Trains running', value: String(trains), Icon: TrainFront },
          { label: 'Passengers', value: passengers != null ? fmtNumber(passengers) : '—', Icon: Users },
          { label: 'Open alerts', value: openAlerts != null ? String(openAlerts) : '—', Icon: Bell },
        ]

  return (
    <section aria-label="Live numbers" className="border-b border-border bg-surface">
      <div className="mx-auto max-w-6xl px-4 py-4">
        {/* dt and dd sit as direct children of the dl — the description-list shape every
            reading of the rule accepts — and the row flow lays the three items out:
            values on the top row, labels below, a divider between the columns. */}
        <dl className="grid grid-cols-3 gap-x-3 sm:gap-x-4">
          {stats.map(({ label, value, Icon }, i) => (
            <Fragment key={label}>
              <dt
                className={
                  'order-2 min-w-0 truncate pb-0.5 text-[11px] leading-tight text-ink-soft sm:text-xs' +
                  (i > 0 ? ' border-l border-border pl-3 sm:pl-4' : '')
                }
              >
                {label}
              </dt>
              <dd
                className={
                  'order-1 flex min-w-0 items-center gap-2' +
                  (i > 0 ? ' border-l border-border pl-3 sm:pl-4' : '')
                }
              >
                <Icon className="h-4 w-4 shrink-0 text-accent sm:h-5 sm:w-5" aria-hidden="true" />
                <span className="display truncate text-xl tabular-nums sm:text-2xl">{value}</span>
              </dd>
            </Fragment>
          ))}
        </dl>
        {user === null && (
          <p className="mt-3 text-xs text-ink-faint">Sign in to see live passenger and alert counts.</p>
        )}
      </div>
    </section>
  )
}

/** Public landing page: the living city, live numbers, what each role can do and a small map. */
export function Landing() {
  const clock = useReplayTime()
  useSceneTick()
  const now = clock.now()

  return (
    <div className="flex min-h-screen flex-col bg-bg text-ink">
      <SkipLink />
      <header className="border-b border-border bg-surface">
        {/* One row, even on phones: logo and name left, Sign in right. The data-source
            badge lives in the hero chip row below instead. */}
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <Logo size={28} />
            <span className="truncate text-base font-semibold tracking-tight sm:text-lg">Orange DigiTwin</span>
          </div>
          <Link
            to="/login"
            className="shrink-0 rounded-lg bg-accent px-4 py-3 text-sm font-medium text-on-accent transition-colors hover:bg-accent-strong"
          >
            Sign in
          </Link>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="flex-1">
        {/* The first screen is the city itself, full-bleed, morning to night by the India clock. */}
        <section className="relative isolate min-h-[100svh] overflow-hidden" aria-label="Nagpur">
          <CityScene phase={phaseForHour(indiaMinuteOfDay(now) / 60)} />
          {/* Top scrim: darkens the sky behind the title for contrast while the city
              below keeps its full colour. Neutral slate, never brown, so the sky
              keeps its own hue underneath. */}
          <div
            className="absolute inset-0"
            aria-hidden="true"
            style={{ background: 'linear-gradient(to bottom, rgba(13,20,36,0.78) 0%, rgba(13,20,36,0.38) 22%, rgba(13,20,36,0) 46%)' }}
          />
          <div className="relative mx-auto flex min-h-[100svh] max-w-6xl flex-col px-4 pt-6 md:pt-8">
            {/* Birds drift across the empty top-right sky — away from the heading text. */}
            <div aria-hidden="true" className="pointer-events-none absolute right-6 top-24 hidden md:block">
              <svg
                width="124"
                height="44"
                viewBox="0 0 124 44"
                fill="none"
                stroke="rgba(255,255,255,0.75)"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <g className="bird-drift">
                  <path d="M10 12q6 -7 12 0q6 -7 12 0" />
                  <path d="M56 30q5 -6 10 0q5 -6 10 0" />
                  <path d="M90 8q4 -5 8 0q4 -5 8 0" />
                </g>
              </svg>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <SimBadge />
              {clock.label() ? (
                <span className="rounded-full bg-surface/90 px-3 py-1 text-xs font-semibold text-ink">{clock.label()}</span>
              ) : null}
              {!clock.replaying && clock.closedNow ? (
                <button
                  type="button"
                  onClick={clock.goReplay}
                  className="rounded-full bg-surface/90 px-3 py-1 text-xs font-semibold text-accent-text transition-colors hover:bg-surface"
                >
                  Show 09:00
                </button>
              ) : null}
              {clock.replaying ? (
                <button
                  type="button"
                  onClick={clock.goLive}
                  className="rounded-full bg-surface/90 px-3 py-1 text-xs font-semibold text-accent-text transition-colors hover:bg-surface"
                >
                  Go live
                </button>
              ) : null}
            </div>
            <p className="kicker kicker-on-dark mt-3">The orange city · digital twin</p>
            <h1 className="display mt-3 max-w-5xl text-4xl leading-[1.05] text-white sm:text-5xl md:text-6xl">
              A living digital twin of Nagpur
            </h1>
            <p className="mt-4 max-w-xl text-base text-white/85 md:text-lg">
              Trains on the move, sensors from across the city, passenger flow and simulated metro
              tickets — one control room, updated every few seconds.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                to="/login"
                className="inline-flex h-11 items-center justify-center rounded-lg bg-accent px-4 text-sm font-medium text-on-accent transition-colors hover:bg-accent-strong"
              >
                Sign in
              </Link>
              <a
                href="#map"
                className="inline-flex h-11 items-center rounded-lg border border-white/40 px-4 text-sm font-medium text-white transition-colors hover:bg-white/10"
              >
                See the city map
              </a>
            </div>
          </div>
        </section>
        <LiveNumbers now={now} replaying={clock.replaying} />
        <SeeItRunning />
        <section aria-label="What you can do" className="mx-auto max-w-6xl px-4 py-10">
          <Reveal>
            <h2 className="display text-2xl">What you can do</h2>
            <p className="mt-1 text-sm text-ink-soft">
              Three demo roles open different doors of the same control room; inside, the city moves on its own clock.
            </p>
          </Reveal>
          <Reveal>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            {roles.map(({ title, text, Icon }) => (
              <div key={title} className="rounded-xl border border-border bg-surface p-4">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-accent-soft text-accent">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <h3 className="mt-2 font-semibold text-accent-text">{title}</h3>
                <p className="mt-1 text-sm text-ink-soft">{text}</p>
              </div>
            ))}
          </div>
          </Reveal>
          <Reveal>
          <div className="mt-4 rounded-xl border border-border bg-surface">
            <div className="grid divide-y divide-border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              {features.map((feature) => (
                <div key={feature.title} className="p-4 sm:p-5">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-accent-soft text-accent">
                    {feature.icon}
                  </span>
                  <h3 className="mt-2 font-semibold">{feature.title}</h3>
                  <p className="mt-1 text-sm text-ink-soft">{feature.text}</p>
                </div>
              ))}
            </div>
          </div>
          </Reveal>
        </section>
        <section id="map" aria-label="City map" className="mx-auto max-w-6xl px-4 pb-12">
          <Reveal>
            <h2 className="display text-2xl">Both lines at a glance</h2>
          </Reveal>
          <Reveal>
          <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
            <div className="rounded-xl border border-border bg-surface p-4">
              <MiniMapCard />
            </div>
            <div className="flex flex-col gap-4">
              <DepartureBoard now={now} className="lg:flex-1" />
              <div className="rounded-xl border border-border bg-surface p-4">
                <h3 className="text-sm font-semibold text-ink">The city on two lines</h3>
                <ul className="mt-2 divide-y divide-border text-sm">
                  {getLines().map((line) => (
                    <li key={line.id} className="flex items-center justify-between gap-2 py-2">
                      <span className="flex min-w-0 items-center gap-2 text-ink-soft">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: line.color }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{line.name}</span>
                      </span>
                      <span className="tnum shrink-0 text-ink">
                        {line.lengthKm.toFixed(1)} km · {line.stations.length} stations
                      </span>
                    </li>
                  ))}
                  <li className="flex items-center justify-between gap-2 py-2">
                    <span className="text-ink-soft">Interchange</span>
                    <span className="shrink-0 text-ink">Sitabuldi</span>
                  </li>
                  <li className="flex items-center justify-between gap-2 py-2">
                    <span className="text-ink-soft">Service</span>
                    <span className="tnum shrink-0 text-ink">06:00–22:00 · every 10 min</span>
                  </li>
                  <li className="flex items-center justify-between gap-2 py-2">
                    <span className="text-ink-soft">Sensor sites</span>
                    <span className="tnum shrink-0 text-ink">{getSites().length}</span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
          </Reveal>
          <p className="mt-3 text-center text-xs text-ink-faint">
            <a
              href="https://www.openstreetmap.org/copyright"
              className="inline-block rounded px-1 py-3 underline decoration-border-strong hover:text-ink"
            >
              © OpenStreetMap contributors
            </a>{' '}
            (ODbL) · station names and opening dates: Wikipedia (CC BY-SA 4.0)
          </p>
        </section>
      </main>
      <footer className="border-t border-border px-4 py-4 text-center text-sm text-ink-faint">
        <Link to="/architecture" className="underline decoration-border-strong hover:text-ink">
          Architecture
        </Link>{' '}
        · Simulation. Not an official service of Maha Metro or the city.
      </footer>
    </div>
  )
}