import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { ApiError, apiFetch, describeError, type ApiDeparture, type ApiReadingPoint, type ApiStation } from '../lib/api'
import { Card, PageHeader } from '../components/ui/Card'
import { Badge, SimBadge } from '../components/ui/Badge'
import { LineBadges, LineDot } from '../components/ui/LineBadge'
import { AsyncSection } from '../components/ui/AsyncSection'
import { EmptyState, ErrorState } from '../components/ui/States'
import { TrendChart } from '../components/ui/TrendChart'
import { formatIndiaTime } from '../lib/time'
import { fmtNumber } from '../lib/format'

type Range = '24h' | '7d'

const RANGE_META: Record<Range, { label: string; bucket: 'hour' | 'day'; timeFormat: 'time' | 'date' }> = {
  '24h': { label: 'last 24 hours', bucket: 'hour', timeFormat: 'time' },
  '7d': { label: 'last 7 days', bucket: 'day', timeFormat: 'date' },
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
          actions={<SimBadge />}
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
                return (
                  <ul className="flex flex-col gap-2">
                    {data.departures.map((d, i) => (
                      <li key={`${d.line}-${d.towards}-${i}`} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-bg px-3 py-2">
                        <span className="flex items-center gap-2 text-sm text-ink">
                          <LineDot line={d.line} />
                          towards {d.towards}
                        </span>
                        <span className="tnum text-sm font-medium text-ink">{formatIndiaTime(d.time)}</span>
                      </li>
                    ))}
                  </ul>
                )
              }}
            </AsyncSection>
          </Card>

          {station !== undefined && (
            <Card title="Live figures">
              <dl className="flex flex-col gap-2 text-sm">
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-soft">Passengers</dt>
                  <dd className="tnum font-medium text-ink">{station.passengers === null ? '—' : fmtNumber(station.passengers)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-soft">Power</dt>
                  <dd className="tnum font-medium text-ink">{station.power_kw === null ? '—' : `${fmtNumber(station.power_kw)} kW`}</dd>
                </div>
              </dl>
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
        </div>
      </div>

    </div>
  )
}