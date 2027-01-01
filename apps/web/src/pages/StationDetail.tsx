import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { trainsAt } from '@twin/shared'
import { ApiError, apiFetch, describeError, type ApiDeparture, type ApiReadingPoint, type ApiStation } from '../lib/api'
import { Card, PageHeader } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { LineBadges, LineDot } from '../components/ui/LineBadge'
import { AsyncSection } from '../components/ui/AsyncSection'
import { EmptyState, ErrorState } from '../components/ui/States'
import { TrendChart } from '../components/ui/TrendChart'
import { Sparkline } from '../components/ui/Sparkline'
import { MetricIcon } from '../components/ui/MetricIcon'
import { StationPosition } from '../components/StationPosition'
import { formatIndiaTime } from '../lib/time'
import { fmtNumber } from '../lib/format'

type Range = '24h' | '7d'

const RANGE_META: Record<Range, { label: string; bucket: 'hour' | 'day'; timeFormat: 'time' | 'date' }> = {
  '24h': { label: 'last 24 hours', bucket: 'hour', timeFormat: 'time' },
  '7d': { label: 'last 7 days', bucket: 'day', timeFormat: 'date' },
}

/** Peak and mean of one metric's readings, or nulls when there are none. */
function summarize(points: ApiReadingPoint[]): { peak: number | null; mean: number | null } {
  if (points.length === 0) return { peak: null, mean: null }
  let peak = points[0].v
  let sum = 0
  for (const p of points) {
    sum += p.v
    if (p.v > peak) peak = p.v
  }
  return { peak, mean: sum / points.length }
}

/** The readings URL for one metric; the 7-day window asks the API for 7 days of data. */
function readingsUrl(stationId: string, metric: string, range: Range): string {
  const params = new URLSearchParams({ source: stationId, metric, bucket: RANGE_META[range].bucket })
  if (range === '7d') {
    params.set('from', new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString())
  }
  return `/api/readings?${params.toString()}`
}

export function StationDetail() {
  const { id } = useParams<{ id: string }>()
  const stationId = id ?? ''
  const [range, setRange] = useState<Range>('24h')
  // The departure board ticks every 30 s so its countdowns stay truthful without
  // re-rendering the page every second.
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000)
    return () => window.clearInterval(id)
  }, [])

  const stationQ = useQuery({
    queryKey: ['station', stationId],
    queryFn: () =>
      apiFetch<{ station: ApiStation; departures: ApiDeparture[] }>(`/api/stations/${encodeURIComponent(stationId)}`),
    // A 4xx answer is final: retrying a missing station only delays the answer.
    retry: (failureCount, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500),
  })

  const readingsReady = stationQ.data !== undefined
  const passengersQ = useQuery({
    queryKey: ['readings', stationId, 'passengers', range],
    queryFn: () => apiFetch<{ points: ApiReadingPoint[] }>(readingsUrl(stationId, 'passengers', range)),
    enabled: readingsReady,
    refetchInterval: 60_000,
  })
  const powerQ = useQuery({
    queryKey: ['readings', stationId, 'power_kw', range],
    queryFn: () => apiFetch<{ points: ApiReadingPoint[] }>(readingsUrl(stationId, 'power_kw', range)),
    enabled: readingsReady,
    refetchInterval: 60_000,
  })

  const station = stationQ.data?.station
  const rangeMeta = RANGE_META[range]

  if (stationQ.isError && stationQ.error instanceof ApiError && stationQ.error.status === 404) {
    return (
      <div className="py-6">
        <h1 className="display text-2xl text-ink">Station not found</h1>
        <p className="mt-2 max-w-prose text-sm text-ink-soft">
          No station with the id "{stationId}" exists on either line.
        </p>
        <Link to="/stations" className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-accent-text hover:underline">
          ← Back to all stations
        </Link>
      </div>
    )
  }

  if (stationQ.isError) {
    return (
      <div>
        <Link to="/stations" className="inline-flex min-h-10 items-center gap-1 text-sm font-medium text-accent-text hover:underline">
          ← All stations
        </Link>
        <div className="mt-4">
          <ErrorState message={describeError(stationQ.error)} onRetry={() => void stationQ.refetch()} />
        </div>
      </div>
    )
  }

  return (
    <div>
      <Link to="/stations" className="inline-flex min-h-10 items-center gap-1 text-sm font-medium text-accent-text hover:underline">
        ← All stations
      </Link>
      <div className="mt-2">
        <PageHeader
          title={station?.name ?? 'Station'}
          subtitle={station !== undefined ? `${station.nameMr} · ${station.lines.length > 1 ? 'Interchange station' : 'Single-line station'}` : undefined}
        />
      </div>
      {station !== undefined && (
        <div className="flex flex-wrap items-center gap-2">
          <LineBadges lines={station.lines} />
          {station.interchange && <Badge tone="neutral">Interchange</Badge>}
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4">
          <Card title="Next departures">
            <AsyncSection query={stationQ}>
              {(data) => {
                if (data.departures.length === 0) {
                  return <p className="py-4 text-sm text-ink-soft">No departures scheduled right now.</p>
                }
                // Trains whose next stop is this station, straight from the timetable:
                // one line that says whether a train is at the platform or on its way.
                const approaching = trainsAt(now).filter((t) => t.nextStationId === stationId)
                const atPlatform = approaching.filter((t) => t.status === 'stopped').length
                const awayMins = approaching
                  .flatMap((t) => {
                    if (t.status === 'stopped' || t.nextArrival === null) return []
                    const m = Math.ceil((Date.parse(t.nextArrival) - now.getTime()) / 60_000)
                    return m > 0 ? [m] : []
                  })
                  .sort((a, b) => a - b)
                return (
                  <>
                    {approaching.length > 0 && (
                      <p className="mb-2 text-xs text-ink-soft">
                        {approaching.length === 1 ? 'One train' : `${approaching.length} trains`} approaching
                        {atPlatform > 0 ? ` · ${atPlatform} at the platform` : ''}
                        {awayMins.length > 0 ? ` · soonest in ${awayMins[0]} min` : ''}
                      </p>
                    )}
                    <ul className="flex flex-col gap-2">
                      {data.departures.map((d, i) => {
                        const mins = Math.max(0, Math.ceil((Date.parse(d.time) - now.getTime()) / 60_000))
                        return (
                          <li
                            key={`${d.line}-${d.towards}-${i}`}
                            className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 ${
                              i === 0 ? 'border-accent/60 bg-accent-soft' : 'border-border bg-bg'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2 text-sm text-ink" title={`towards ${d.towards}`}>
                              <LineDot line={d.line} />
                              <span className="line-clamp-2">towards {d.towards}</span>
                            </span>
                            <span className="flex shrink-0 items-center gap-2">
                              <span className="tnum rounded-full border border-border bg-surface px-2 py-0.5 text-xs text-ink-soft">
                                {mins === 0 ? 'Due now' : `in ${mins} min`}
                              </span>
                              <span className="tnum text-sm font-medium text-ink">{formatIndiaTime(d.time)}</span>
                            </span>
                          </li>
                        )
                      })}
                    </ul>
                  </>
                )
              }}
            </AsyncSection>
          </Card>

          {station !== undefined && (
            <Card title="Live figures">
              <div className="flex flex-col gap-3 text-sm">
                {([
                  {
                    label: 'Passengers',
                    metric: 'passengers',
                    value: station.passengers === null ? '—' : fmtNumber(station.passengers),
                    points: passengersQ.data?.points.map((p) => p.v) ?? [],
                    color: 'var(--c-line-orange)',
                  },
                  {
                    label: 'Power',
                    metric: 'power_kw',
                    value: station.power_kw === null ? '—' : `${fmtNumber(station.power_kw)} kW`,
                    points: powerQ.data?.points.map((p) => p.v) ?? [],
                    color: 'var(--c-accent)',
                  },
                ] as const).map((f) => (
                  <div key={f.metric} className="flex items-center gap-2.5">
                    <MetricIcon metric={f.metric} className="h-4 w-4 shrink-0 text-ink-faint" />
                    <span className="text-ink-soft">{f.label}</span>
                    <span className="tnum ml-auto font-medium text-ink">{f.value}</span>
                    <Sparkline values={f.points} color={f.color} className="h-6 w-20 shrink-0" />
                  </div>
                ))}
                <p className="text-xs text-ink-faint">The small lines show the last 24 hours.</p>
              </div>
            </Card>
          )}
        </div>

        <div className="lg:col-span-2">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="chart-range" className="text-sm font-medium text-ink">
              Range
            </label>
            <select
              id="chart-range"
              value={range}
              onChange={(e) => setRange(e.target.value as Range)}
              className="h-10 cursor-pointer rounded-lg border border-border-strong bg-surface px-2 text-sm text-ink"
            >
              <option value="24h">24 hours</option>
              <option value="7d">7 days</option>
            </select>
          </div>

          <div className="mt-2 grid gap-4 xl:grid-cols-2">
            <Card title={`Passengers at this station — ${rangeMeta.label}`}>
              <AsyncSection query={passengersQ}>
                {(data) =>
                  data.points.length === 0 ? (
                    <EmptyState title="No readings yet" text="No passenger data for the selected range." />
                  ) : (
                    <TrendChart
                      points={data.points}
                      color="var(--c-line-orange)"
                      unit="passengers"
                      label={`Passengers at ${station?.name ?? 'this station'}`}
                      rangeLabel={rangeMeta.label}
                      timeFormat={rangeMeta.timeFormat}
                    />
                  )
                }
              </AsyncSection>
            </Card>
            <Card title={`Power at this station — ${rangeMeta.label}`}>
              <AsyncSection query={powerQ}>
                {(data) =>
                  data.points.length === 0 ? (
                    <EmptyState title="No readings yet" text="No power data for the selected range." />
                  ) : (
                    <TrendChart
                      points={data.points}
                      color="var(--c-accent)"
                      unit="kW"
                      label={`Power at ${station?.name ?? 'this station'}`}
                      rangeLabel={rangeMeta.label}
                      timeFormat={rangeMeta.timeFormat}
                    />
                  )
                }
              </AsyncSection>
            </Card>
          </div>

          {/* The charts only fill the upper half of the column; the summary of the
              selected range keeps the column balanced and answers "how was this
              station over these days" without reading the curves. */}
          <Card title="Range summary" className="mt-4">
            {passengersQ.data === undefined && powerQ.data === undefined ? (
              <p className="py-2 text-sm text-ink-soft">Waiting for the readings…</p>
            ) : (
              (() => {
                const p = summarize(passengersQ.data?.points ?? [])
                const w = summarize(powerQ.data?.points ?? [])
                const cells = [
                  { label: 'Peak passengers', value: p.peak === null ? '—' : fmtNumber(Math.round(p.peak)), unit: 'people' },
                  { label: 'Mean passengers', value: p.mean === null ? '—' : fmtNumber(Math.round(p.mean)), unit: 'people' },
                  { label: 'Peak power', value: w.peak === null ? '—' : fmtNumber(Math.round(w.peak * 10) / 10), unit: 'kW' },
                  { label: 'Mean power', value: w.mean === null ? '—' : fmtNumber(Math.round(w.mean * 10) / 10), unit: 'kW' },
                ]
                const readings = (passengersQ.data?.points.length ?? 0) + (powerQ.data?.points.length ?? 0)
                return (
                  <>
                    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {cells.map((c) => (
                        <div key={c.label} className="rounded-lg border border-border bg-bg px-3 py-2">
                          <dt className="text-xs font-medium uppercase tracking-wide text-ink-faint">{c.label}</dt>
                          <dd className="tnum mt-1 text-sm font-semibold text-ink">
                            {c.value} <span className="text-xs font-normal text-ink-soft">{c.unit}</span>
                          </dd>
                        </div>
                      ))}
                    </dl>
                    <p className="mt-3 text-xs text-ink-faint">
                      {fmtNumber(readings)} readings in {rangeMeta.label}.
                    </p>
                  </>
                )
              })()
            )}
          </Card>
        </div>

        {station !== undefined && (
          <div className="lg:col-span-3">
            <Card title="Position on the line">
              <StationPosition stationId={stationId} now={now} />
            </Card>
          </div>
        )}
      </div>

    </div>
  )
}