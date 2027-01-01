import type { Metric } from '@twin/shared'
import { getSites, getStations, metricsForSource, readingValue } from '@twin/shared'
import type { Queryable } from '../db/client'

/** One series: a source and one of its metrics. */
export interface Series {
  sourceId: string
  metric: Metric
}

/** One reading row: a series and its value at a moment. */
export interface ReadingRow extends Series {
  value: number
}

/** Every source and metric of the twin: 37 stations with 2 metrics and 12 sites with 2 metrics. */
export function allSeries(): Series[] {
  const series: Series[] = []
  for (const station of getStations()) {
    for (const metric of metricsForSource(station.id)) series.push({ sourceId: station.id, metric })
  }
  for (const site of getSites()) {
    for (const metric of metricsForSource(site.id)) series.push({ sourceId: site.id, metric })
  }
  return series
}

/** One reading for every source and metric at `at`. Pure. */
export function readingsFor(at: Date): ReadingRow[] {
  return allSeries().map(({ sourceId, metric }) => ({ sourceId, metric, value: readingValue(sourceId, metric, at) }))
}

/**
 * Inserts one reading per source and metric at `at`, ignoring rows that already
 * exist. Returns how many rows were actually inserted.
 */
export async function insertReadings(q: Queryable, at: Date): Promise<number> {
  const rows = readingsFor(at)
  const values: string[] = []
  const params: unknown[] = []
  for (const row of rows) {
    const base = params.length
    params.push(at, row.sourceId, row.metric, row.value)
    values.push(`($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4})`)
  }
  const res = await q.query(
    `INSERT INTO readings (time, source_id, metric, value) VALUES ${values.join(', ')} ON CONFLICT (time, source_id, metric) DO NOTHING`,
    params,
  )
  return res.rowCount ?? 0
}

/** Refreshes the newest value of every series, for fast "current value" lookups. */
export async function updateLatestReadings(q: Queryable, at: Date): Promise<void> {
  const rows = readingsFor(at)
  const values: string[] = []
  const params: unknown[] = []
  for (const row of rows) {
    const base = params.length
    params.push(row.sourceId, row.metric, row.value, at)
    values.push(`($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4})`)
  }
  await q.query(
    `INSERT INTO latest_readings (source_id, metric, value, time) VALUES ${values.join(', ')} ON CONFLICT (source_id, metric) DO UPDATE SET value = EXCLUDED.value, time = EXCLUDED.time`,
    params,
  )
}

/**
 * The interval timestamps missed while the database was away, on the interval
 * grid, at most `maxCount` of them. Used to fill the chart gap after a reconnect.
 */
export function missedReadingTimes(fromMs: number, toMs: number, intervalMs: number, maxCount: number): number[] {
  if (intervalMs <= 0 || toMs <= fromMs) return []
  const first = Math.floor(fromMs / intervalMs) * intervalMs + intervalMs
  const out: number[] = []
  for (let t = first; t < toMs && out.length < maxCount; t += intervalMs) out.push(t)
  return out
}

/**
 * The reading timestamps a tick should write: every interval-grid point after
 * `lastReadingMs` up to and including the current one, at most `maxCount` of them.
 * Empty when the tick falls in the same grid cell as the last write.
 */
export function readingTimesFor(lastReadingMs: number, nowMs: number, intervalMs: number, maxCount: number): number[] {
  if (intervalMs <= 0) return []
  const gridNowMs = Math.floor(nowMs / intervalMs) * intervalMs
  // missedReadingTimes excludes its end, so pass gridNowMs + 1 to include this tick's point.
  return missedReadingTimes(lastReadingMs, gridNowMs + 1, intervalMs, maxCount)
}