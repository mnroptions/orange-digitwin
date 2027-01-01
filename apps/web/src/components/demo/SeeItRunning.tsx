/**
 * The landing-page demo section: a live map with moving trains, a four-step
 * ticket journey, an hour slider that drives passenger dots, demo account
 * cards and a lazily-loaded 3D city teaser. Everything is computed in the
 * browser from @twin/shared — no protected endpoint, no sign-in.
 */
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Box, Pause, Play } from 'lucide-react'
import { clsx } from 'clsx'
import {
  dayActivity,
  departuresAt,
  getLines,
  getStations,
  indiaHourFloat,
  journeysAt,
  positionAt,
  readingValue,
  startOfIndiaDay,
  trainsAt,
} from '@twin/shared'
import { Reveal } from '../ui/Reveal'
import { TicketQr } from '../ticket/TicketQr'
import { fmtNumber } from '../../lib/format'
import { formatIndiaTime } from '../../lib/time'

const City3D = lazy(() => import('../city/City3D').then((m) => ({ default: m.City3D })))

const HOUR_MIN = 6
const HOUR_MAX = 21.5
const JOURNEY_STEPS = ['Choose stations', 'Pay', 'QR ticket', 'Gate opens'] as const

/** True when the visitor asked the system to reduce motion. */
function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(prefersReducedMotion)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => setReduced(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return reduced
}

/** 9.5 -> "09:30". */
function hourLabel(hour: number): string {
  const h = Math.floor(hour)
  const m = Math.round((hour - h) * 60)
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

function linePath(line: { points: [number, number, number][] }): string {
  return line.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0]} ${p[1]}`).join(' ')
}

/** The network map with moving trains, passenger dots sized by hour, and flowing dots. */
function DemoMap() {
  const stations = getStations()
  const lines = getLines()
  const reduced = useReducedMotion()
  const [hour, setHour] = useState(() =>
    Math.min(HOUR_MAX, Math.max(HOUR_MIN, Math.round(indiaHourFloat(new Date()) * 2) / 2)),
  )
  const [nowMs, setNowMs] = useState(() => Date.now())

  // Trains advance in real time; the slider shifts the whole picture in hours.
  useEffect(() => {
    if (reduced) return
    const id = window.setInterval(() => setNowMs(Date.now()), 400)
    return () => window.clearInterval(id)
  }, [reduced])

  const at = useMemo(
    () => new Date(startOfIndiaDay(new Date()).getTime() + hour * 3_600_000 + (nowMs % 3_600_000)),
    [hour, nowMs],
  )

  const trains = trainsAt(at)
  const passenger = useMemo(() => {
    const counts = new Map<string, number>()
    let max = 1
    let total = 0
    for (const s of stations) {
      const v = readingValue(s.id, 'passengers', at)
      counts.set(s.id, v)
      total += v
      if (v > max) max = v
    }
    return { counts, max, total }
  }, [stations, at])

  const activity = dayActivity(indiaHourFloat(at))
  const flowDots = useMemo(() => {
    const dots: { key: string; x: number; y: number; color: string }[] = []
    const lapMs = 24_000
    const progress = reduced ? 0.15 : (nowMs % lapMs) / lapMs
    for (const line of lines) {
      const count = Math.round(3 + 7 * activity)
      for (let i = 0; i < count; i++) {
        const f = (((i + 0.5) / count + progress) % 1 + 1) % 1
        const pos = positionAt(line.id, f * line.lengthKm)
        dots.push({ key: `${line.id}-${i}`, x: pos.x, y: pos.y, color: line.color })
      }
    }
    return dots
  }, [lines, activity, nowMs, reduced])

  const mapBox = useMemo(() => {
    const xs = stations.map((s) => s.x)
    const ys = stations.map((s) => s.y)
    const x0 = Math.min(...xs) - 28
    const x1 = Math.max(...xs) + 28
    const y0 = Math.min(...ys) - 28
    const y1 = Math.max(...ys) + 28
    return { x0, y0, x1, y1, viewBox: `${x0} ${y0} ${x1 - x0} ${y1 - y0}` }
  }, [stations])

  const lineColor = (lineId: string): string =>
    lines.find((l) => l.id === lineId)?.color ?? 'var(--c-ink)'

  return (
    <div>
      <svg
        viewBox={mapBox.viewBox}
        className="h-80 w-full sm:h-96"
        role="img"
        aria-label={`Demo map: ${trains.length} trains moving on both lines at ${hourLabel(hour)}`}
      >
        {/* Panel backdrop: the network is nearly square, so a wide card letterboxes it.
            This rect paints the whole svg box so the map reads as a panel, not a floating line. */}
        <rect
          x={mapBox.x0 - 400}
          y={mapBox.y0 - 400}
          width={mapBox.x1 - mapBox.x0 + 800}
          height={mapBox.y1 - mapBox.y0 + 800}
          rx={10}
          fill="var(--c-surface-2)"
        />
        {/* Passenger dots under the lines, sized by the chosen hour. */}
        {stations.map((s) => {
          const v = passenger.counts.get(s.id) ?? 0
          const r = 4 + 8 * Math.sqrt(v / passenger.max)
          return (
            <circle
              key={`p-${s.id}`}
              cx={s.x}
              cy={s.y}
              r={r}
              fill={lineColor(s.lines[0])}
              opacity={0.22}
            />
          )
        })}
        {/* The two lines. */}
        {lines.map((line) => (
          <path
            key={line.id}
            d={linePath(line)}
            fill="none"
            stroke={line.color}
            strokeWidth={5}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={0.9}
          />
        ))}
        {/* Flow dots riding the tracks. */}
        {flowDots.map((dot) => (
          <circle key={dot.key} cx={dot.x} cy={dot.y} r={3} fill={dot.color} opacity={0.55} />
        ))}
        {/* Station markers; interchanges get a heavier ring. */}
        {stations.map((s) => (
          <circle
            key={`s-${s.id}`}
            cx={s.x}
            cy={s.y}
            r={s.interchange ? 6 : 4}
            fill="var(--c-surface)"
            stroke={s.interchange ? 'var(--c-ink)' : lineColor(s.lines[0])}
            strokeWidth={s.interchange ? 2.6 : 1.8}
          />
        ))}
        {/* Trains. */}
        {trains.map((t) => (
          <circle key={t.id} cx={t.x} cy={t.y} r={4.2} fill={lineColor(t.line)} stroke="var(--c-surface)" strokeWidth={1.4} />
        ))}
      </svg>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-soft">
        {lines.map((line) => (
          <span key={line.id} className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: line.color }} aria-hidden="true" />
            {line.name}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border border-ink bg-surface" aria-hidden="true" />
          {stations.length} stations
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-ink/40" aria-hidden="true" />
          passengers per station
        </span>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <label htmlFor="demo-hour" className="text-xs font-medium text-ink-soft">
          Time of day
        </label>
        <input
          id="demo-hour"
          type="range"
          min={HOUR_MIN}
          max={HOUR_MAX}
          step={0.5}
          value={hour}
          onChange={(e) => setHour(Number(e.target.value))}
          aria-valuetext={hourLabel(hour)}
          className="day-slider min-w-32 flex-1 cursor-pointer"
        />
        <span className="tnum text-sm font-semibold text-ink">{hourLabel(hour)}</span>
      </div>
      <p className="mt-2 text-xs text-ink-faint">
        {trains.length} trains on the move · {fmtNumber(Math.round(passenger.total))} passengers in
        stations at {hourLabel(hour)} · everything computed in your browser
      </p>
    </div>
  )
}

/** Four-step ticket journey: stations, pay, QR ticket, gate. Autoplays, clickable. */
function DemoJourney() {
  const stations = getStations()
  const lines = getLines()
  const reduced = useReducedMotion()
  const [fromId, setFromId] = useState('khapri')
  const [toId, setToId] = useState('lokmanya-nagar')
  const [step, setStep] = useState(0)
  const [auto, setAuto] = useState(() => !prefersReducedMotion())

  useEffect(() => {
    if (!auto || reduced) return
    const id = window.setInterval(() => setStep((s) => (s + 1) % JOURNEY_STEPS.length), 3400)
    return () => window.clearInterval(id)
  }, [auto, reduced])

  const plan = useMemo(() => journeysAt(fromId, toId, new Date(), 1)[0] ?? null, [fromId, toId])
  const stationName = (id: string): string => stations.find((s) => s.id === id)?.name ?? id
  const lineName = (id: string): string => lines.find((l) => l.id === id)?.name ?? id
  const lineColor = (id: string): string => lines.find((l) => l.id === id)?.color ?? 'var(--c-ink)'
  const ticketCode = useMemo(() => {
    if (plan === null) return 'DEMO0000'
    return plan.legs.map((l) => l.trainId.replace(/\D/g, '')).join('').slice(0, 8).toUpperCase() || 'DEMO0000'
  }, [plan])

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2">
        {JOURNEY_STEPS.map((label, i) => (
          <button
            key={label}
            type="button"
            onClick={() => {
              setStep(i)
              setAuto(false)
            }}
            aria-pressed={step === i}
            className={
              step === i
                ? 'rounded-full border border-accent bg-accent-soft px-3 py-2 text-xs font-medium text-accent-text'
                : 'rounded-full border border-border bg-surface px-3 py-2 text-xs font-medium text-ink-soft transition-colors hover:text-ink'
            }
          >
            {i + 1}. {label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setAuto((a) => !a)}
          aria-label={auto ? 'Pause the demo journey' : 'Play the demo journey'}
          className="rounded-full border border-border bg-surface p-1.5 text-ink-soft transition-colors hover:text-ink"
        >
          {auto ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
        </button>
      </div>

      {step === 0 && (
        <div className="mt-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-medium text-ink-soft">
              From
              <select
                value={fromId}
                onChange={(e) => setFromId(e.target.value)}
                className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink"
              >
                {stations.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-ink-soft">
              To
              <select
                value={toId}
                onChange={(e) => setToId(e.target.value)}
                className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink"
              >
                {stations.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {plan === null ? (
            <p className="mt-3 text-sm text-ink-soft">Choose two different stations to see the fare and the next departures.</p>
          ) : (
            <div className="mt-3">
              <p className="text-sm text-ink">
                Fare <span className="tnum font-semibold">₹{plan.amount}</span> · {plan.km.toFixed(1)} km
                {plan.legs.length > 1 ? ' · change at Sitabuldi' : ''}
              </p>
              <ul className="mt-2 divide-y divide-border text-sm text-ink-soft">
                {plan.legs.map((leg, i) => (
                  <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                    <span className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: lineColor(leg.line) }} aria-hidden="true" />
                      {lineName(leg.line)} · {stationName(leg.from)} → {stationName(leg.to)}
                    </span>
                    <span className="tnum">
                      {formatIndiaTime(leg.departs)} → {formatIndiaTime(leg.arrives)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {/* Real next departures from the chosen station — useful even when the two
              stations are the same and no journey can be planned. */}
          <div className="mt-4">
            <p className="text-xs font-semibold text-ink-soft">Next departures from {stationName(fromId)}</p>
            <ul className="mt-1 divide-y divide-border text-sm text-ink-soft">
              {departuresAt(fromId, new Date(), 3).map((d, i) => (
                <li key={i} className="flex items-center justify-between gap-2 py-1">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: lineColor(d.line) }} aria-hidden="true" />
                    <span className="truncate">towards {d.towards}</span>
                  </span>
                  <span className="tnum shrink-0">{formatIndiaTime(d.time)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {step === 1 && (
        <div className="mt-3 rounded-lg border border-border bg-surface-2 p-3 text-sm">
          <div className="flex items-center justify-between">
            <span className="text-ink-soft">Demo wallet</span>
            <span className="tnum font-semibold text-ink">₹500.00</span>
          </div>
          <div className="mt-1 flex items-center justify-between">
            <span className="text-ink-soft">Fare</span>
            <span className="tnum font-semibold text-ink">−₹{(plan?.amount ?? 0).toFixed(2)}</span>
          </div>
          <div className="mt-1 flex items-center justify-between border-t border-border pt-1">
            <span className="text-ink-soft">Balance after</span>
            <span className="tnum font-semibold text-ink">₹{(500 - (plan?.amount ?? 0)).toFixed(2)}</span>
          </div>
          <button
            type="button"
            onClick={() => setStep(2)}
            disabled={plan === null}
            className="mt-3 w-full rounded-lg bg-accent px-3 py-2 text-sm font-medium text-on-accent transition-colors hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-50"
          >
            Pay ₹{plan?.amount ?? 0}
          </button>
        </div>
      )}

      {step === 2 && plan !== null && (
        <div className="mt-3 flex flex-wrap items-center gap-4">
          <TicketQr code={ticketCode} size={104} />
          <div className="min-w-0 text-sm">
            <p className="font-semibold text-ink">
              {stationName(fromId)} → {stationName(toId)}
            </p>
            <p className="mt-1 text-ink-soft">
              Departs {formatIndiaTime(plan.legs[0].departs)}
              {plan.legs.length > 1 ? `, change at Sitabuldi ${formatIndiaTime(plan.legs[1].departs)}` : ''}
            </p>
            <p className="tnum mt-1 text-ink-soft">
              Fare ₹{plan.amount} · code {ticketCode}
            </p>
            <p className="mt-1 text-xs text-ink-faint">Demo ticket — not valid for travel.</p>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="mt-3">
          <div aria-hidden="true" className="relative mx-auto h-28 w-full max-w-64 overflow-hidden rounded-xl border border-border bg-surface-2">
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="rounded-lg border border-border bg-surface px-3 py-2 text-center text-xs text-ink-soft">
                <TicketGlyph />
                <span className="tnum mt-1 block font-medium text-ink">{ticketCode}</span>
              </div>
            </div>
            <div className={clsx('demo-gate-panel absolute inset-y-0 left-0 w-1/2 border-r border-accent-strong bg-accent/85', step === 3 && '-translate-x-full')} />
            <div className={clsx('demo-gate-panel absolute inset-y-0 right-0 w-1/2 border-l border-accent-strong bg-accent/85', step === 3 && 'translate-x-full')} />
          </div>
          <p className="mt-2 text-center text-sm text-ink-soft">
            {step === 3 ? 'Gate open — welcome aboard.' : 'Approach the gate with your QR ticket…'}
          </p>
        </div>
      )}
      <p className="mt-auto pt-4 text-xs text-ink-faint">
        The demo plays on its own — click a step above to jump to it, and move the map&apos;s time slider to change the crowd.
      </p>
    </div>
  )
}

/** A small ticket glyph for the gate scene. */
function TicketGlyph() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="M3 9V6a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v3a2 2 0 0 0 0 6v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a2 2 0 0 0 0-6Z" />
      <path d="M14 5v14" strokeDasharray="2 2" />
    </svg>
  )
}

const DEMO_ACCOUNTS = [
  { label: 'Passenger', username: 'demouser', text: 'Trains, tickets, wallet and gates.' },
  { label: 'Operator', username: 'demoadmin', text: 'Alerts, gate control and revenue.' },
  { label: 'Super admin', username: 'superadmin', text: 'Everything, including accounts.' },
]

/** Three demo account cards; each button opens the login with the name filled in. */
function DemoAccounts() {
  return (
    <div className="mt-3 grid gap-3 sm:grid-cols-3">
      {DEMO_ACCOUNTS.map((acc) => (
        <div key={acc.username} className="flex flex-col rounded-xl border border-border bg-surface p-4">
          <p className="text-sm font-semibold text-ink">{acc.label}</p>
          <p className="mt-1 text-xs text-ink-soft">{acc.text}</p>
          <p className="mt-2 font-mono text-xs text-ink-faint">
            {acc.username} / {acc.username}
          </p>
          <Link
            to={`/login?user=${acc.username}`}
            className="mt-3 inline-flex h-10 items-center justify-center rounded-lg bg-accent px-3 text-sm font-medium text-on-accent transition-colors hover:bg-accent-strong"
          >
            Use this account
          </Link>
        </div>
      ))}
    </div>
  )
}

/** The 3D city teaser: loads the real City3D only when scrolled into view. */
function CityTeaser() {
  const ref = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (el === null || typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true)
          io.disconnect()
        }
      },
      { rootMargin: '300px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])

  return (
    <div ref={ref} className="mt-6 overflow-hidden rounded-xl border border-border bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <Box size={16} className="text-accent" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-ink">The city in three dimensions</h3>
        </div>
        <Link to="/login" className="py-2 text-xs font-medium text-accent-text hover:underline">
          Sign in for the full view
        </Link>
      </div>
      <div className="h-64 md:h-80">
        {visible ? (
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center text-sm text-ink-faint">Loading the 3D city…</div>
            }
          >
            <City3D atParam={null} />
          </Suspense>
        ) : (
          <div className="flex h-full items-center justify-center bg-gradient-to-b from-accent-soft/50 to-bg px-4 text-center text-sm text-ink-soft">
            The 3D city loads as you scroll here.
          </div>
        )}
      </div>
    </div>
  )
}

export function SeeItRunning() {
  return (
    <section aria-label="See it running" id="demo" className="border-b border-border bg-surface/50">
      <div className="mx-auto max-w-6xl px-4 py-10">
        <Reveal>
          <h2 className="display text-2xl text-ink">See it running</h2>
          <p className="mt-1 max-w-2xl text-sm text-ink-soft">
            A working preview that runs entirely in your browser — no sign-in, no real money. Move the time
            slider, follow one ticket from search to gate, and peek at the city in three dimensions.
          </p>
        </Reveal>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Reveal>
            <div className="h-full rounded-xl border border-border bg-surface p-4">
              <h3 className="text-sm font-semibold text-ink">The network, live</h3>
              <DemoMap />
            </div>
          </Reveal>
          <Reveal>
            <div className="h-full rounded-xl border border-border bg-surface p-4">
              <h3 className="text-sm font-semibold text-ink">One ticket, start to gate</h3>
              <DemoJourney />
            </div>
          </Reveal>
        </div>
        <Reveal>
          <h3 className="mt-8 text-sm font-semibold text-ink">Try it with a demo account</h3>
          <DemoAccounts />
        </Reveal>
        <Reveal>
          <CityTeaser />
        </Reveal>
      </div>
    </section>
  )
}