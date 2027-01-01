import { Suspense, lazy, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { getSites, getStations, trainsAt } from '@twin/shared'
import { Logo } from '../components/Logo'
import { CityScene, phaseForHour } from '../components/CityScene'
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
  },
  {
    title: 'Operator',
    text: 'Everything a passenger sees, plus alerts with limits, gate control and revenue on every ticket.',
  },
  {
    title: 'Super admin',
    text: 'Everything, plus accounts, roles, the audit log and the demo reset.',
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

  const stats: { label: string; value: string }[] =
    user === null
      ? [
          { label: 'Trains running', value: String(trains) },
          { label: 'Stations on both lines', value: String(getStations().length) },
          { label: 'Sensor sites across the city', value: String(getSites().length) },
        ]
      : [
          { label: 'Trains running', value: String(trains) },
          { label: 'Passengers in stations', value: passengers != null ? fmtNumber(passengers) : '—' },
          { label: 'Open alerts', value: openAlerts != null ? String(openAlerts) : '—' },
        ]

  return (
    <section aria-label="Live numbers" className="border-b border-border bg-surface">
      <div className="mx-auto max-w-6xl px-4 py-5">
        <dl className="grid grid-cols-3 gap-4 sm:gap-6">
          {stats.map((stat) => (
            <div key={stat.label}>
              <dd className="display text-2xl tabular-nums sm:text-3xl">{stat.value}</dd>
              <dt className="kicker mt-1">{stat.label}</dt>
            </div>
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
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div className="flex items-center gap-2">
            <Logo size={28} />
            <span className="text-base font-semibold tracking-tight sm:text-lg">Orange DigiTwin</span>
          </div>
          <div className="flex items-center gap-3">
            <SimBadge />
            <Link
              to="/login"
              className="rounded-lg bg-accent px-4 py-3 text-sm font-medium text-on-accent transition-colors hover:bg-accent-strong"
            >
              Sign in
            </Link>
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="flex-1">
        {/* The first screen is the city itself, full-bleed, morning to night by the India clock. */}
        <section className="relative isolate min-h-[100svh] overflow-hidden" aria-label="Nagpur">
          <CityScene phase={phaseForHour(indiaMinuteOfDay(now) / 60)} />
          {/* Top scrim: darkens the sky behind the title for contrast while the city
              below keeps its full colour. */}
          <div
            className="absolute inset-0"
            aria-hidden="true"
            style={{ background: 'linear-gradient(to bottom, rgba(36,26,18,0.78) 0%, rgba(36,26,18,0.38) 22%, rgba(36,26,18,0) 46%)' }}
          />
          <div className="relative mx-auto flex min-h-[100svh] max-w-6xl flex-col px-4 pt-6 md:pt-8">
            <div className="flex flex-wrap items-center gap-2">
              {clock.label() ? (
                <span className="rounded-full bg-surface/90 px-3 py-1 text-xs font-semibold text-ink">{clock.label()}</span>
              ) : null}
              {clock.mode === 'live' && clock.closedNow ? (
                <button
                  type="button"
                  onClick={clock.goReplay}
                  className="rounded-full bg-surface/90 px-3 py-1 text-xs font-semibold text-accent-text transition-colors hover:bg-surface"
                >
                  Show 09:00
                </button>
              ) : null}
              {clock.mode !== 'live' ? (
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
        <LiveNumbers now={now} replaying={clock.mode !== 'live'} />
        <section className="mx-auto max-w-6xl px-4 py-10">
          <h2 className="display text-2xl">What you can do</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            {roles.map((role) => (
              <div key={role.title} className="rounded-xl border border-border bg-surface p-4">
                <h3 className="font-semibold text-accent-text">{role.title}</h3>
                <p className="mt-1 text-sm text-ink-soft">{role.text}</p>
              </div>
            ))}
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            {features.map((feature) => (
              <div key={feature.title} className="rounded-xl border border-border bg-surface p-4">
                <div className="text-accent">{feature.icon}</div>
                <h3 className="mt-2 font-semibold">{feature.title}</h3>
                <p className="mt-1 text-sm text-ink-soft">{feature.text}</p>
              </div>
            ))}
          </div>
        </section>
        <section id="map" className="mx-auto max-w-2xl px-4 pb-12">
          <h2 className="display text-2xl">Both lines at a glance</h2>
          <div className="mt-4 rounded-xl border border-border bg-surface p-4">
            <MiniMapCard />
          </div>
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
        Simulation. Not an official service of Maha Metro or the city.
      </footer>
    </div>
  )
}