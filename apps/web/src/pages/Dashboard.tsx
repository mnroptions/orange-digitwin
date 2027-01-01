import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { clsx } from 'clsx'
import { Bell, DoorOpen, Ticket, TrainFront, Users, Wind, Zap } from 'lucide-react'
import { isStationId, trainsAt } from '@twin/shared'
import { apiFetch, type ApiAlert, type ApiReadingPoint, type ApiSite, type ApiStation } from '../lib/api'
import { AsyncSection } from '../components/ui/AsyncSection'
import { Badge } from '../components/ui/Badge'
import { LineDot } from '../components/ui/LineBadge'
import { Card, PageHeader } from '../components/ui/Card'
import { Stat } from '../components/ui/Stat'
import { TrendChart } from '../components/ui/TrendChart'
import { Meter } from '../components/ui/Meter'
import { MetricIcon } from '../components/ui/MetricIcon'
import { NetworkStrip } from '../components/NetworkStrip'
import { MiniMap } from '../components/MiniMap'
import { formatIndiaRelative } from '../lib/time'
import { trendDelta } from '../lib/chart'
import { fmtNumber, metricLabel, overPercent } from '../lib/format'
import { useReplayTime } from '../lib/useReplayTime'

const TRAFFIC_REFETCH_MS = 15_000

type Range = '24h' | '7d'

const RANGE_META: Record<Range, { label: string; deltaLabel: string; bucket: 'hour' | 'day'; timeFormat: 'time' | 'date' }> = {
  '24h': { label: 'last 24 hours', deltaLabel: '24 h ago', bucket: 'hour', timeFormat: 'time' },
  '7d': { label: 'last 7 days', deltaLabel: '7 days ago', bucket: 'day', timeFormat: 'date' },
}

/** The readings URL for one metric; the 7-day window asks the API for 7 days of data. */
function readingsUrl(source: string, metric: string, range: Range): string {
  const params = new URLSearchParams({ source, metric, bucket: RANGE_META[range].bucket })
  if (range === '7d') {
    params.set('from', new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString())
  }
  return `/api/readings?${params.toString()}`
}

interface StatsBody {
  today: { sold: number; amount: number; refunded: number }
  /** Hourly trend per tile, for the sparklines; missing on older payloads. */
  series?: {
    passengers: ApiReadingPoint[]
    tickets: ApiReadingPoint[]
    alerts: ApiReadingPoint[]
    pm25: ApiReadingPoint[]
    power: ApiReadingPoint[]
  }
}

interface ApiEvent {
  kind: 'gate' | 'ticket' | 'alert'
  at: string
  stationId: string | null
  stationName: string | null
  direction: string | null
  fromName: string | null
  toName: string | null
  amount: number | null
  metric: string | null
  value: number | null
}

/** The hourly values of one tile's trend, or an empty list when absent. */
function sparkOf(data: StatsBody, key: keyof NonNullable<StatsBody['series']>): number[] {
  return data.series?.[key].map((p) => p.v) ?? []
}

/** The badge and buttons that say which time the dashboard shows. "Go live"
 *  appears only while a replay is actually on screen; "Show 09:00" only while
 *  the page is live but the service is closed. */
function ClockBadge({ clock }: { clock: ReturnType<typeof useReplayTime> }) {
  return (
    <div className="flex items-center gap-2">
      {clock.label() ? (
        <span className="rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-accent-text">{clock.label()}</span>
      ) : (
        <span className="rounded-full bg-success-soft px-3 py-1 text-xs font-semibold text-success">Live</span>
      )}
      {clock.replaying ? (
        <button
          type="button"
          onClick={clock.goLive}
          className="rounded-full border border-border-strong px-3 py-1 text-xs font-medium text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink"
        >
          Go live
        </button>
      ) : clock.closedNow ? (
        <button
          type="button"
          onClick={clock.goReplay}
          className="rounded-full border border-border-strong px-3 py-1 text-xs font-medium text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink"
        >
          Show 09:00
        </button>
      ) : null}
    </div>
  )
}

/** One row of the busiest-stations list: name, a bar sized to the leader and the count. */
function StationRow({ station, max }: { station: ApiStation; max: number }) {
  const passengers = station.passengers ?? 0
  const line = station.lines[0]
  const color = line === 'aqua' ? 'var(--c-line-aqua)' : 'var(--c-line-orange)'
  return (
    <li className="flex items-center gap-3">
      <LineDot line={line} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <Link to={`/stations/${station.id}`} className="truncate text-sm font-medium text-ink hover:text-accent-text">
            {station.name}
          </Link>
          <span className="tnum text-sm text-ink-soft">{fmtNumber(passengers)}</span>
        </div>
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
          <div
            className="h-full rounded-full"
            style={{ width: `${Math.max(4, (passengers / max) * 100)}%`, backgroundColor: color }}
          />
        </div>
      </div>
    </li>
  )
}

/** One row of the newest-alerts list: what broke, how far past the limit, and when. */
function AlertRow({ alert }: { alert: ApiAlert }) {
  const over = overPercent(alert.value, alert.limit)
  return (
    <li className="rounded-lg border border-border bg-bg px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex min-w-0 items-center gap-2 text-sm font-medium text-ink">
          <MetricIcon metric={alert.metric} className="h-4 w-4 shrink-0 text-danger" />
          {isStationId(alert.sourceId) ? (
            <Link to={`/stations/${alert.sourceId}`} className="truncate hover:text-accent-text">
              {alert.sourceName}
            </Link>
          ) : (
            <span className="truncate">{alert.sourceName}</span>
          )}
        </p>
        <span className="flex items-center gap-2">
          {over > 0 && <span className="rounded-full bg-danger-soft px-2 py-0.5 text-xs font-semibold text-danger">+{over}%</span>}
          <Badge tone="danger">Open</Badge>
        </span>
      </div>
      <p className="mt-0.5 text-xs text-ink-soft">
        {metricLabel(alert.metric)} <span className="tnum font-medium text-ink">{fmtNumber(alert.value)}</span> · limit{' '}
        {fmtNumber(alert.limit)} · {formatIndiaRelative(alert.createdAt)}
      </p>
      <Meter value={alert.value} limit={alert.limit} className="mt-1.5 h-1 w-40 max-w-full" />
    </li>
  )
}

/** One row of the live activity list: what happened, where, and how long ago. */
function EventRow({ event }: { event: ApiEvent }) {
  let icon: ReactNode
  let text: string
  if (event.kind === 'gate') {
    icon = <DoorOpen className="h-4 w-4 shrink-0 text-ink-faint" />
    text = `${event.direction === 'exit' ? 'Exited at' : 'Entered at'} ${event.stationName ?? 'a station'}`
  } else if (event.kind === 'ticket') {
    icon = <Ticket className="h-4 w-4 shrink-0 text-ink-faint" />
    text = `Ticket ${event.fromName ?? '?'} → ${event.toName ?? '?'} · ₹${fmtNumber(event.amount ?? 0)}`
  } else {
    icon = <Bell className="h-4 w-4 shrink-0 text-danger" />
    text = `${event.stationName ?? 'A source'} · ${metricLabel(event.metric ?? '')} alert`
  }
  return (
    <li className="flex items-center gap-2.5 text-sm">
      {icon}
      {/* Two lines instead of an ellipsis: the destination is the word that matters. */}
      <span className="min-w-0 flex-1 line-clamp-2 text-ink">{text}</span>
      <span className="shrink-0 text-xs text-ink-faint">{formatIndiaRelative(event.at)}</span>
    </li>
  )
}

/** Current value and change-over-range chip shown above each trend chart. */
function ChartStat({ points, unit, deltaLabel, riseIsBad }: { points: ApiReadingPoint[]; unit: string; deltaLabel: string; riseIsBad: boolean }) {
  if (points.length === 0) return null
  const delta = trendDelta(points)
  const chipClass =
    delta === null || delta === 0 || !riseIsBad
      ? 'bg-surface-2 text-ink-soft'
      : delta > 0
        ? 'bg-danger-soft text-danger'
        : 'bg-success-soft text-success'
  return (
    <div className="mb-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <span className="tnum text-xl font-semibold text-ink">{fmtNumber(Math.round(points[points.length - 1].v))}</span>
      <span className="text-xs text-ink-faint">{unit}</span>
      {delta !== null && (
        <span className={clsx('rounded-full px-2 py-0.5 text-xs font-medium', chipClass)}>
          {delta >= 0 ? '▲' : '▼'} {Math.abs(delta)}% vs {deltaLabel}
        </span>
      )}
    </div>
  )
}

/** The control room: network strip, live numbers, busiest stations, newest alerts, charts and the map. */
export function Dashboard() {
  const clock = useReplayTime()
  const trains = trainsAt(clock.now())
  // One sample per hour across the last 24 hours, for the trains tile's sparkline.
  const nowMs = clock.now().getTime()
  const trainTrend = Array.from({ length: 25 }, (_, i) => trainsAt(new Date(nowMs - (24 - i) * 3600_000)).length)
  const [range, setRange] = useState<Range>('24h')
  const rangeMeta = RANGE_META[range]

  // In replay mode the station figures follow the replayed clock, so the
  // dashboard never mixes night-time counts with a 09:00 replay.
  const replaying = clock.replaying
  const stationsQ = useQuery({
    queryKey: ['stations', replaying ? 'replay' : 'live'],
    queryFn: () =>
      apiFetch<{ stations: ApiStation[] }>(
        replaying ? `/api/stations?at=${encodeURIComponent(clock.now().toISOString())}` : '/api/stations',
      ),
    refetchInterval: TRAFFIC_REFETCH_MS,
  })
  const sitesQ = useQuery({
    queryKey: ['sites'],
    queryFn: () => apiFetch<{ sites: ApiSite[] }>('/api/sites'),
    refetchInterval: TRAFFIC_REFETCH_MS,
  })
  const alertsQ = useQuery({
    queryKey: ['alerts', 'open'],
    queryFn: () => apiFetch<{ alerts: ApiAlert[] }>('/api/alerts?status=open'),
    refetchInterval: TRAFFIC_REFETCH_MS,
  })
  const statsQ = useQuery({
    queryKey: ['stats', 'today'],
    queryFn: () => apiFetch<StatsBody>('/api/stats'),
    refetchInterval: TRAFFIC_REFETCH_MS,
  })
  const eventsQ = useQuery({
    queryKey: ['events', 10],
    queryFn: () => apiFetch<{ events: ApiEvent[] }>('/api/events?limit=10'),
    refetchInterval: TRAFFIC_REFETCH_MS,
  })
  const passengersChartQ = useQuery({
    queryKey: ['readings', 'sitabuldi', 'passengers', range],
    queryFn: () => apiFetch<{ points: ApiReadingPoint[] }>(readingsUrl('sitabuldi', 'passengers', range)),
    refetchInterval: 60_000,
  })
  const pm25ChartQ = useQuery({
    queryKey: ['readings', 'site-gandhi-bagh', 'pm25', range],
    queryFn: () => apiFetch<{ points: ApiReadingPoint[] }>(readingsUrl('site-gandhi-bagh', 'pm25', range)),
    refetchInterval: 60_000,
  })

  return (
    <div>
      <PageHeader
        title="Dashboard"
        subtitle="Key figures from across the simulated city."
      />

      <Card title="The network right now" actions={<ClockBadge clock={clock} />}>
        <NetworkStrip clock={clock} />
      </Card>

      {/* Three tiles per row on desktop: bigger figures, no wrapped labels, equal height. */}
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3">
        <AsyncSection query={stationsQ}>
          {() => (
            <Stat
              label="Trains running"
              value={trains.length}
              note={trains.length === 0 ? 'Service closed, 06:00–22:00' : 'On both lines'}
              icon={<TrainFront className="h-4 w-4" />}
              spark={trainTrend}
            />
          )}
        </AsyncSection>
        <AsyncSection query={stationsQ}>
          {(data) => {
            const busiest = [...data.stations].sort((a, b) => (b.passengers ?? 0) - (a.passengers ?? 0))[0]
            return (
              <Stat
                label="Passengers"
                value={fmtNumber(data.stations.reduce((sum, s) => sum + (s.passengers ?? 0), 0))}
                note={
                  busiest !== undefined
                    ? `Across ${data.stations.length} stations · ${busiest.name} leads with ${fmtNumber(busiest.passengers ?? 0)}`
                    : `Across ${data.stations.length} stations`
                }
                icon={<Users className="h-4 w-4" />}
                spark={statsQ.data !== undefined ? sparkOf(statsQ.data, 'passengers') : undefined}
              />
            )
          }}
        </AsyncSection>
        <AsyncSection query={statsQ}>
          {(data) => (
            <Stat
              label="Tickets sold"
              value={fmtNumber(data.today.sold)}
              // No-break spaces keep the separator off the line start when the note wraps on phones.
              note={`₹${fmtNumber(data.today.amount)} collected today\u00A0·\u00A0${fmtNumber(data.today.refunded)} refunded`}
              icon={<Ticket className="h-4 w-4" />}
              spark={sparkOf(data, 'tickets')}
            />
          )}
        </AsyncSection>
        <AsyncSection query={sitesQ}>
          {(data) => {
            const readings = data.sites.map((s) => s.pm25).filter((v): v is number => v !== null)
            const avg = readings.length === 0 ? 0 : Math.round((readings.reduce((a, b) => a + b, 0) / readings.length) * 10) / 10
            const worst = data.sites.reduce<{ name: string; v: number } | null>(
              (acc, s) => (s.pm25 !== null && (acc === null || s.pm25 > acc.v) ? { name: s.name, v: s.pm25 } : acc),
              null,
            )
            return (
              <Stat
                label="Air quality"
                value={avg}
                unit="µg/m³"
                note={
                  worst !== null
                    ? `PM2.5 average of ${readings.length} sites · ${worst.name} worst at ${Math.round(worst.v)}`
                    : `PM2.5 average of ${readings.length} sites`
                }
                icon={<Wind className="h-4 w-4" />}
                spark={statsQ.data !== undefined ? sparkOf(statsQ.data, 'pm25') : undefined}
              />
            )
          }}
        </AsyncSection>
        <AsyncSection query={stationsQ}>
          {(data) => {
            const top = [...data.stations].sort((a, b) => (b.power_kw ?? 0) - (a.power_kw ?? 0))[0]
            return (
              <Stat
                label="Power"
                value={fmtNumber(Math.round(data.stations.reduce((sum, s) => sum + (s.power_kw ?? 0), 0)))}
                unit="kW"
                note={
                  top !== undefined && (top.power_kw ?? 0) > 0
                    ? `At all stations · ${top.name} draws ${fmtNumber(Math.round(top.power_kw ?? 0))} kW`
                    : 'At all stations'
                }
                icon={<Zap className="h-4 w-4" />}
                spark={statsQ.data !== undefined ? sparkOf(statsQ.data, 'power') : undefined}
              />
            )
          }}
        </AsyncSection>
        <AsyncSection query={alertsQ}>
          {(data) => {
            const recent = data.alerts.filter((a) => Date.now() - new Date(a.createdAt).getTime() < 3_600_000).length
            return (
              <Stat
                label="Open alerts"
                value={data.alerts.length}
                note={
                  data.alerts.length === 0
                    ? 'All clear'
                    : `${data.alerts.length} open${recent > 0 ? ` · ${recent} new in the last hour` : ''}`
                }
                icon={<Bell className="h-4 w-4" />}
                spark={statsQ.data !== undefined ? sparkOf(statsQ.data, 'alerts') : undefined}
              />
            )
          }}
        </AsyncSection>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Card
          title="Busiest stations"
          actions={<Link to="/stations" className="text-sm font-medium text-accent-text hover:underline">All stations</Link>}
        >
          <AsyncSection query={stationsQ}>
            {(data) => {
              const busiest = [...data.stations]
                .sort((a, b) => (b.passengers ?? 0) - (a.passengers ?? 0))
                .slice(0, 6)
              const max = Math.max(1, busiest[0]?.passengers ?? 1)
              return (
                <ul className="flex flex-col gap-3">
                  {busiest.map((station) => (
                    <StationRow key={station.id} station={station} max={max} />
                  ))}
                </ul>
              )
            }}
          </AsyncSection>
        </Card>
        <Card
          title="Newest open alerts"
          actions={<Link to="/alerts" className="text-sm font-medium text-accent-text hover:underline">View all alerts</Link>}
        >
          <AsyncSection query={alertsQ}>
            {(data) => {
              if (data.alerts.length === 0) {
                return <p className="py-4 text-sm text-ink-soft">No open alerts. The city is running normally.</p>
              }
              return (
                <ul className="flex flex-col gap-2">
                  {data.alerts.slice(0, 5).map((alert) => (
                    <AlertRow key={alert.id} alert={alert} />
                  ))}
                </ul>
              )
            }}
          </AsyncSection>
        </Card>
        <Card title="Live activity">
          <AsyncSection query={eventsQ}>
            {(data) => {
              if (data.events.length === 0) {
                return <p className="py-4 text-sm text-ink-soft">Nothing has passed through the gates yet today.</p>
              }
              return (
                <ul className="flex flex-col gap-2.5">
                  {data.events.map((event, i) => (
                    <EventRow key={`${event.kind}-${i}`} event={event} />
                  ))}
                </ul>
              )
            }}
          </AsyncSection>
        </Card>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <label htmlFor="chart-range" className="text-sm font-medium text-ink">
          Chart range
        </label>
        <select
          id="chart-range"
          value={range}
          onChange={(e) => setRange(e.target.value as Range)}
          className="h-9 cursor-pointer rounded-lg border border-border-strong bg-surface px-2 text-sm text-ink"
        >
          <option value="24h">24 hours</option>
          <option value="7d">7 days</option>
        </select>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card title={`Passengers at Sitabuldi — ${rangeMeta.label}`}>
          <AsyncSection query={passengersChartQ}>
            {(data) => (
              <>
                <ChartStat points={data.points} unit="passengers" deltaLabel={rangeMeta.deltaLabel} riseIsBad={false} />
                <TrendChart
                  points={data.points}
                  color="var(--c-line-orange)"
                  unit="passengers"
                  label="Passengers at Sitabuldi"
                  rangeLabel={rangeMeta.label}
                  timeFormat={rangeMeta.timeFormat}
                />
              </>
            )}
          </AsyncSection>
        </Card>
        <Card title={`PM2.5 at Gandhi Bagh — ${rangeMeta.label}`}>
          <AsyncSection query={pm25ChartQ}>
            {(data) => (
              <>
                <ChartStat points={data.points} unit="µg/m³" deltaLabel={rangeMeta.deltaLabel} riseIsBad />
                <TrendChart
                  points={data.points}
                  color="var(--c-warning)"
                  unit="µg/m³"
                  label="PM2.5 at Gandhi Bagh"
                  rangeLabel={rangeMeta.label}
                  timeFormat={rangeMeta.timeFormat}
                />
              </>
            )}
          </AsyncSection>
        </Card>
      </div>

      <div className="mt-4">
        <Card title="City at a glance" actions={<Link to="/map" className="inline-block px-2 py-2.5 text-sm font-medium text-accent-text hover:underline">Open map</Link>}>
          <div className="mx-auto max-w-md">
            <MiniMap />
          </div>
        </Card>
      </div>
    </div>
  )
}