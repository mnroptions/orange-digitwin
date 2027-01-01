import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Pause, Play } from 'lucide-react'
import { getLine, getStation, mapData } from '@twin/shared'
import { apiFetch, describeError, type ApiFlow, type ApiRevenue } from '../lib/api'
import { useAuth } from '../auth'
import { Card, PageHeader } from '../components/ui/Card'
import { AsyncSection } from '../components/ui/AsyncSection'
import { EmptyState } from '../components/ui/States'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { SelectField } from '../components/ui/Field'
import { LineDot } from '../components/ui/LineBadge'
import { DIR_DOWN_COLOR, DIR_UP_COLOR, FlowCanvas } from '../components/flow/FlowCanvas'
import { fmtNumber, formatTrainLabel } from '../lib/format'
import { formatIndiaTime, indiaMinuteOfDay } from '../lib/time'

const HOURS_OPTIONS = [
  { value: '24', label: 'Last 24 hours' },
  { value: '48', label: 'Last 48 hours' },
  { value: '168', label: 'Last 7 days' },
]

/** How many departures the list shows before the operator asks for everything. */
const DEPARTURE_LIMIT = 20

/** An empty flow so the map is drawn before the first answer arrives. */
const EMPTY_FLOW: ApiFlow = { stations: [], pairs: [], trains: [], byHour: [] }

/** Human station name for a station id. */
function stationName(id: string): string {
  return getStation(id)?.name ?? id
}

/** The current hour of the India day, 0 to 23. */
function currentIndiaHour(): number {
  return Math.floor(indiaMinuteOfDay(new Date()) / 60)
}

/** `09:00` for hour 9. */
function hourLabel(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`
}

/** The fraction of a train's places that is sold, 0 to 1. */
function fillFraction(sold: number, places: number): number {
  return sold / Math.max(1, places)
}

/** The hour of the India day at which a train leaves. */
function trainHour(iso: string): number {
  return Math.floor(indiaMinuteOfDay(new Date(iso)) / 60)
}

/** One bar in the diagram view: a station pair with its share of the flow. */
function PairBar({ pair, maxCount }: { pair: { from: string; to: string; count: number }; maxCount: number }) {
  const width = Math.max(4, (pair.count / maxCount) * 100)
  return (
    <li className="flex flex-col gap-1 py-1.5">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="min-w-0 break-words text-ink">
          {stationName(pair.from)} → {stationName(pair.to)}
        </span>
        <span className="tnum shrink-0 text-ink-soft">{fmtNumber(pair.count)} travellers</span>
      </div>
      <div className="h-2.5 w-full rounded-full bg-surface-2">
        <div className="h-full rounded-full bg-accent" style={{ width: `${width}%` }} aria-hidden="true" />
      </div>
    </li>
  )
}

export function Flow() {
  const { user } = useAuth()
  // The hour lives in the URL so a moment of the day is shareable.
  const [searchParams, setSearchParams] = useSearchParams()
  const [hours, setHours] = useState('24')
  const [view, setView] = useState<'map' | 'diagram'>('map')
  const [paused, setPaused] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [showAllDepartures, setShowAllDepartures] = useState(false)
  // The minute of the India day (0–1439) lives in the URL as `hour`, so a
  // moment of the day is shareable; the canvas plays the day out smoothly.
  const [minute, setMinuteRaw] = useState(() => {
    // Number(null) is 0, so an absent parameter must not become hour 0.
    const raw = searchParams.get('hour')
    const p = raw === null || raw.trim() === '' ? Number.NaN : Number(raw)
    const h = Number.isInteger(p) && p >= 0 && p <= 23 ? p : currentIndiaHour()
    return h * 60
  })

  const hour = Math.floor(minute / 60)

  const setHour = (h: number) => {
    setMinuteRaw(h * 60)
    setSearchParams({ hour: String(h) }, { replace: true })
  }

  const canSeeTrainLoad = user !== null && (user.role === 'operator' || user.role === 'superadmin')

  const flowQ = useQuery({
    queryKey: ['flow', hours, hour],
    queryFn: () => apiFetch<ApiFlow>(`/api/flow?hours=${hours}&hour=${hour}`),
    refetchInterval: 30_000,
  })

  // Load per train over the whole window comes from the revenue answer, which only operators may see.
  const revenueQ = useQuery({
    queryKey: ['revenue', hours],
    enabled: canSeeTrainLoad,
    queryFn: () => apiFetch<ApiRevenue>(`/api/revenue?hours=${hours}`),
  })

  // The map is drawn straight from the stations, so a picture is always on the
  // page — before the first answer arrives and while one is missing.
  const flowData = flowQ.data
  const pairs = flowData?.pairs ?? []
  const totalPassages = pairs.reduce((sum, p) => sum + p.count, 0)
  const topPairs = [...pairs].sort((a, b) => b.count - a.count).slice(0, 5)
  const topPairMax = pairs.reduce((m, p) => Math.max(m, p.count), 1)
  const activity = new Map((flowData?.stations ?? []).map((s) => [s.id, s.entries + s.exits]))
  // The side column also ranks stations by entries plus exits, so the space
  // under the pairs ranking carries information instead of staying empty.
  const topStations = [...activity.entries()].filter(([, act]) => act > 0).sort((a, b) => b[1] - a[1]).slice(0, 5)
  const topStationMax = topStations.reduce((m, [, act]) => Math.max(m, act), 1)
  let busiestId: string | null = null
  let busiestCount = 0
  for (const [id, act] of activity) {
    if (act > busiestCount) {
      busiestId = id
      busiestCount = act
    }
  }
  const topStation = busiestId === null ? null : stationName(busiestId)
  // Passages per hour for the slim bar under the map; flat while the first answer loads.
  const hourCounts = new Map((flowData?.byHour ?? []).map((h) => [h.hour, h.count]))
  const hourMax = Math.max(1, ...(flowData?.byHour ?? []).map((h) => h.count))
  const busiestHour = (flowData?.byHour ?? []).reduce(
    (best, h) => (best === null || h.count > best.count ? h : best),
    null as { hour: number; count: number } | null,
  )

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Passenger flow"
        subtitle="How passengers move between stations through the day, and how full each train runs."
        actions={
          <>
            <SelectField id="flow-hours" label="Time window" className="w-40" value={hours} onChange={(e) => setHours(e.target.value)}>
              {HOURS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </SelectField>
          </>
        }
      />

      <Card
        title={view === 'map' ? 'Flow on the map' : 'Flow as a diagram'}
        actions={
          <div className="flex items-center gap-2">
            <Button size="sm" variant={view === 'map' ? 'secondary' : 'ghost'} aria-pressed={view === 'map'} onClick={() => setView('map')}>
              Map
            </Button>
            <Button
              size="sm"
              variant={view === 'diagram' ? 'secondary' : 'ghost'}
              aria-pressed={view === 'diagram'}
              onClick={() => setView('diagram')}
            >
              Diagram
            </Button>
          </div>
        }
      >
        {view === 'map' ? (
          <div className="flex flex-col gap-3 xl:flex-row">
            <div className="flex min-w-0 flex-1 flex-col gap-3">
            <FlowCanvas flow={flowData ?? EMPTY_FLOW} paused={paused} playing={playing} minute={minute} onHourChange={setHour} />
            {/* One slim line instead of three stacked blocks, so the map and the
                hour/play bar under it share the first screen. The freeze control is
                named apart from the day player's play button on purpose. */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border pt-2 text-xs text-ink-soft">
              <Button size="sm" variant="ghost" className="shrink-0" aria-pressed={paused} onClick={() => setPaused((p) => !p)}>
                {paused ? <Play size={12} aria-hidden="true" /> : <Pause size={12} aria-hidden="true" />}
                {paused ? 'Resume dots' : 'Freeze dots'}
              </Button>
              <span className="flex items-center gap-1.5">
                <span aria-hidden="true" className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: DIR_UP_COLOR }} />
                <span aria-hidden="true" className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: DIR_DOWN_COLOR }} />
                Dots follow the lines, colour shows direction
              </span>
              <span className="flex items-center gap-1.5">
                <svg width="16" height="16" className="shrink-0" aria-hidden="true">
                  <circle cx="8" cy="8" r="6.5" fill="none" stroke="var(--c-accent)" strokeOpacity="0.4" strokeWidth="1.5" />
                  <circle cx="8" cy="8" r="3.5" fill="var(--c-accent)" />
                </svg>
                Station circles pulse with entries and exits
              </span>
              <span className="flex items-center gap-1.5">
                <svg width="28" height="12" className="shrink-0" aria-hidden="true">
                  <circle cx="5" cy="6" r="3.5" fill="var(--c-ink-faint)" opacity="0.35" />
                  <circle cx="16" cy="6" r="5" fill="var(--c-ink-faint)" />
                </svg>
                Train halo shows how full it runs
              </span>
              <span className="tnum">
                <span className="font-medium text-ink">{fmtNumber(pairs.length)}</span> flows ·{' '}
                <span className="font-medium text-ink">{fmtNumber(totalPassages)}</span> passages at {hourLabel(hour)}
                {topStation !== null && <> · busiest {topStation}</>}
              </span>
              <span className="text-[10px] text-ink-faint">{mapData.credit}</span>
            </div>
            {flowQ.isError && (
              <p role="alert" className="text-sm text-danger">
                {describeError(flowQ.error)}
              </p>
            )}
            {flowData !== undefined && flowData.pairs.length === 0 && (
              <EmptyState
                title={`No gate passages at ${hourLabel(hour)}`}
                text={
                  flowData.byHour.some((h) => h.count > 0)
                    ? 'Jump to the busiest hour of this window, or press play to watch a day unfold.'
                    : 'No journeys were recorded in this window.'
                }
                action={
                  busiestHour !== null ? (
                    <Button size="sm" variant="secondary" onClick={() => setHour(busiestHour.hour)}>
                      Jump to {hourLabel(busiestHour.hour)}
                    </Button>
                  ) : undefined
                }
              />
            )}
            </div>
            {/* The map is letterboxed in its wide panel, so wide screens use the
                side space for a live ranking of the busiest pairs. */}
            {topPairs.length > 0 && (
              <aside
                aria-label="Busiest pairs at this hour"
                className="hidden shrink-0 flex-col gap-2 border-t border-border pt-3 xl:flex xl:w-64 xl:border-t-0 xl:border-l xl:pt-0 xl:pl-4"
              >
                <h3 className="text-sm font-semibold text-ink">Busiest pairs</h3>
                <ol className="flex flex-col gap-2.5">
                  {topPairs.map((p, i) => (
                    <li key={`${p.from}-${p.to}`} className="flex flex-col gap-1">
                      <div className="flex items-baseline justify-between gap-2 text-sm">
                        <span className="min-w-0 break-words text-ink">
                          <span className="tnum text-ink-faint">{i + 1}.</span> {stationName(p.from)} → {stationName(p.to)}
                        </span>
                        <span className="tnum shrink-0 text-ink-soft">{fmtNumber(p.count)}</span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-surface-2">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{ width: `${Math.max(4, (p.count / topPairMax) * 100)}%` }}
                          aria-hidden="true"
                        />
                      </div>
                    </li>
                  ))}
                </ol>
                {topStations.length > 0 && (
                  <div className="border-t border-border pt-2">
                    <h3 className="text-sm font-semibold text-ink">Busiest stations</h3>
                    <ol className="mt-2 flex flex-col gap-2.5">
                      {topStations.map(([id, act], i) => (
                        <li key={id} className="flex flex-col gap-1">
                          <div className="flex items-baseline justify-between gap-2 text-sm">
                            <span className="min-w-0 break-words text-ink">
                              <span className="tnum text-ink-faint">{i + 1}.</span> {stationName(id)}
                            </span>
                            <span className="tnum shrink-0 text-ink-soft">{fmtNumber(act)}</span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-surface-2">
                            <div
                              className="h-full rounded-full bg-accent"
                              style={{ width: `${Math.max(4, (act / topStationMax) * 100)}%` }}
                              aria-hidden="true"
                            />
                          </div>
                        </li>
                      ))}
                    </ol>
                    <p className="mt-1 text-xs text-ink-soft">Entries and exits per station, live at {hourLabel(hour)}.</p>
                  </div>
                )}
                <p className="text-xs text-ink-soft">Live at {hourLabel(hour)} — the list moves with the day.</p>
              </aside>
            )}
          </div>
        ) : (
          <AsyncSection query={flowQ}>
            {(data) =>
              data.pairs.length === 0 ? (
                <EmptyState title="No flow yet" text="No journeys were recorded in this window." />
              ) : (
                <div className="flex flex-col gap-4">
                  <div>
                    <h3 className="mb-1 text-sm font-semibold text-ink">Strongest pairs</h3>
                    <ul className="divide-y divide-border">
                      {data.pairs.map((pair) => (
                        <PairBar key={`${pair.from}-${pair.to}`} pair={pair} maxCount={Math.max(...data.pairs.map((p) => p.count))} />
                      ))}
                    </ul>
                  </div>
                  <div>
                    <h3 className="mb-1 text-sm font-semibold text-ink">Entries and exits per station</h3>
                    <div role="region" aria-label="Entries and exits per station, scroll sideways to see every column" tabIndex={0} className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b border-border text-left text-ink-soft">
                            <th scope="col" className="py-1.5 pr-4 font-medium">Station</th>
                            <th scope="col" className="py-1.5 pr-4 text-right font-medium">Entries</th>
                            <th scope="col" className="py-1.5 pr-4 text-right font-medium">Exits</th>
                            <th scope="col" className="py-1.5 text-right font-medium">Total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[...data.stations]
                            .sort((a, b) => b.entries + b.exits - (a.entries + a.exits))
                            .map((station) => (
                              <tr key={station.id} className="border-b border-border last:border-b-0">
                                <td className="py-1.5 pr-4 text-ink">{stationName(station.id)}</td>
                                <td className="tnum py-1.5 pr-4 text-right text-ink-soft">{fmtNumber(station.entries)}</td>
                                <td className="tnum py-1.5 pr-4 text-right text-ink-soft">{fmtNumber(station.exits)}</td>
                                <td className="tnum py-1.5 text-right text-ink-soft">{fmtNumber(station.entries + station.exits)}</td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )
            }
          </AsyncSection>
        )}
      </Card>

      {/* A slim bar under the map: play the day, pick an hour bar, jump to now. */}
      <div className="rounded-xl border border-border bg-surface px-3 py-2">
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            className="shrink-0"
            onClick={() => setPlaying((p) => !p)}
            aria-pressed={playing}
          >
            {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
            {playing ? 'Pause' : 'Play'}
          </Button>
          <div role="group" aria-label="Hours of the day, scroll sideways to see all" className="flex min-w-0 flex-1 items-end gap-1 overflow-x-auto pb-1">
            {Array.from({ length: 24 }, (_, h) => {
              const count = hourCounts.get(h) ?? 0
              const height = flowData === undefined ? 20 : count === 0 ? 8 : Math.max(16, (count / hourMax) * 100)
              return (
                <button
                  key={h}
                  type="button"
                  aria-label={`${hourLabel(h)} — ${fmtNumber(count)} passages`}
                  title={`${hourLabel(h)} — ${fmtNumber(count)} passages`}
                  onClick={() => setHour(h)}
                  className="flex h-10 min-w-10 flex-1 shrink-0 items-end rounded-sm transition-colors"
                >
                  <span
                    className="w-full rounded-sm transition-all"
                    style={{
                      height: `${height}%`,
                      backgroundColor: h === hour ? 'var(--c-accent)' : 'var(--c-border-strong)',
                    }}
                  />
                </button>
              )
            })}
          </div>
          <span className="tnum w-14 shrink-0 text-center text-sm font-semibold text-ink">{hourLabel(hour)}</span>
          <Button
            size="sm"
            variant="ghost"
            className="shrink-0"
            onClick={() => {
              setHour(currentIndiaHour())
              setPlaying(false)
            }}
          >
            Now
          </Button>
        </div>
      </div>

      <Card title="Entries and exits">
        <AsyncSection query={flowQ}>
          {(data) => {
            const sorted = [...data.stations].sort((a, b) => b.entries + b.exits - (a.entries + a.exits)).slice(0, 8)
            const totalEntries = data.stations.reduce((sum, s) => sum + s.entries, 0)
            const totalExits = data.stations.reduce((sum, s) => sum + s.exits, 0)
            return sorted.length === 0 || sorted.every((s) => s.entries + s.exits === 0) ? (
              <EmptyState
                title={`Quiet at ${hourLabel(hour)}`}
                text="Every station shows zero passages in this hour. Jump to the busiest hour above, or press play."
              />
            ) : (
              <div>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-[11px] uppercase tracking-wide text-ink-faint">
                      <th scope="col" className="pb-1 font-medium">Station</th>
                      <th scope="col" className="pb-1 text-right font-medium">Entries</th>
                      <th scope="col" className="pb-1 text-right font-medium">Exits</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {sorted.map((st) => (
                      <tr key={st.id}>
                        <td className="py-1.5 pr-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <LineDot line={getStation(st.id)?.lines[0] ?? 'orange'} />
                            <span className="break-words font-medium text-ink">{stationName(st.id)}</span>
                          </div>
                        </td>
                        <td className="tnum py-1.5 pl-2 text-right text-ink">{fmtNumber(st.entries)}</td>
                        <td className="tnum py-1.5 pl-2 text-right text-ink-soft">{fmtNumber(st.exits)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-border text-xs">
                      <th scope="row" className="pt-2 text-left font-medium text-ink-soft">
                        All {data.stations.length} stations, {hourLabel(hour)}
                      </th>
                      <td className="tnum pt-2 pl-2 text-right font-semibold text-ink">{fmtNumber(totalEntries)}</td>
                      <td className="tnum pt-2 pl-2 text-right font-semibold text-ink">{fmtNumber(totalExits)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )
          }}
        </AsyncSection>
      </Card>

      <Card title="Load per train">
        <div className="flex flex-col gap-4">
          <AsyncSection query={flowQ}>
            {(data) => {
              const trains = data.trains.filter((t) => trainHour(t.departs) === hour)
              const later = data.trains.map((t) => trainHour(t.departs)).filter((h) => h > hour).sort((a, b) => a - b)
              if (trains.length === 0) {
                return (
                  <EmptyState
                    title={`No trains depart at ${hourLabel(hour)}`}
                    text={
                      later.length > 0
                        ? `The next departure is at ${hourLabel(later[0])}. Press play to move through the day.`
                        : 'The day is over; press play to move into the next one.'
                    }
                  />
                )
              }
              // The fullest trains come first — that is the question the list answers.
              const sorted = [...trains].sort((a, b) => fillFraction(b.sold, b.places) - fillFraction(a.sold, a.places))
              return (
                <div>
                  <p className="mb-2 text-xs text-ink-faint">Trains leaving at {hourLabel(hour)}, fullest first.</p>
                  <ul className="flex flex-col gap-3">
                    {sorted.map((t) => (
                      <li key={`${t.trainId}-${t.departs}`} className="flex items-center gap-3">
                        <LineDot line={t.line} />
                        <div className="min-w-0 flex-1">
                          <p className="tnum truncate text-sm font-medium text-ink">{formatTrainLabel(t.line, t.trainId, t.departs)}</p>
                          <div className="mt-1 h-1.5 w-full rounded-full bg-surface-2">
                            <div
                              className="h-1.5 rounded-full transition-all"
                              style={{
                                width: `${Math.min(100, fillFraction(t.sold, t.places) * 100)}%`,
                                backgroundColor: getLine(t.line)?.color,
                              }}
                            />
                          </div>
                        </div>
                        <span className="tnum w-28 shrink-0 text-right text-xs text-ink-soft">
                          {fmtNumber(t.sold)}/{fmtNumber(t.places)} · {Math.round(fillFraction(t.sold, t.places) * 100)}%
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )
            }}
          </AsyncSection>

          {!canSeeTrainLoad ? (
            <p className="text-sm text-ink-soft">The full list of every departure is for operators and super admins.</p>
          ) : (
            <div className="border-t border-border pt-3">
              <p className="mb-2 text-xs text-ink-faint">Every departure in the selected window.</p>
              <AsyncSection query={revenueQ}>
                {(data) => {
                  if (data.byTrain.length === 0) {
                    return <EmptyState title="No departures" text="No trains departed in this window." />
                  }
                  // Sorted by departure time, and only the fullest 20 rows are shown
                  // until the operator asks for everything.
                  const byTime = [...data.byTrain].sort((a, b) => a.departs.localeCompare(b.departs))
                  const byFill = [...byTime].sort((a, b) => fillFraction(b.sold, b.places) - fillFraction(a.sold, a.places))
                  const rows = showAllDepartures ? byTime : byFill.slice(0, DEPARTURE_LIMIT)
                  return (
                    <div>
                      <div role="region" aria-label="Load per train, scroll sideways to see every column" tabIndex={0} className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-border text-left text-ink-soft">
                              <th scope="col" className="py-1.5 pr-4 font-medium">Train</th>
                              <th scope="col" className="py-1.5 pr-4 font-medium">Departs</th>
                              <th scope="col" className="py-1.5 pr-4 text-right font-medium">Sold</th>
                              <th scope="col" className="py-1.5 text-right font-medium">Load</th>
                            </tr>
                          </thead>
                          <tbody>
                            {rows.map((train) => (
                              <tr key={train.trainId} className="border-b border-border last:border-b-0">
                                <td className="py-1.5 pr-4 text-ink">
                                  <span className="inline-flex items-center gap-2 whitespace-nowrap">
                                    <LineDot line={train.line} />
                                    {train.line === 'orange' ? 'Orange' : 'Aqua'} {train.trainId.split('-')[1] === 'up' ? '↑' : '↓'}
                                  </span>
                                </td>
                                <td className="tnum py-1.5 pr-4 text-ink-soft">{formatIndiaTime(train.departs)}</td>
                                <td className="tnum py-1.5 pr-4 text-right text-ink-soft">
                                  {fmtNumber(train.sold)} / {fmtNumber(train.places)}
                                </td>
                                <td className="py-1.5 text-right">
                                  <Badge tone={train.sold >= train.places ? 'warning' : 'neutral'}>
                                    {Math.round(fillFraction(train.sold, train.places) * 100)}% full
                                  </Badge>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div className="mt-3 flex items-center gap-3">
                        <p className="text-xs text-ink-faint">
                          {showAllDepartures
                            ? `All ${fmtNumber(data.byTrain.length)} departures, sorted by time.`
                            : `Showing the ${DEPARTURE_LIMIT} fullest of ${fmtNumber(data.byTrain.length)} departures, by fill.`}
                        </p>
                        <Button size="sm" variant="secondary" onClick={() => setShowAllDepartures((v) => !v)}>
                          {showAllDepartures ? 'Show the fullest' : `Show all ${fmtNumber(data.byTrain.length)}`}
                        </Button>
                      </div>
                    </div>
                  )
                }}
              </AsyncSection>
            </div>
          )}
        </div>
      </Card>
    </div>
  )
}