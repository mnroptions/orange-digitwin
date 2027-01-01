import type { Queryable } from '../db/client'
import type { Metric } from '@twin/shared'
import { getSites, getStations, metricsForSource, readingValue } from '@twin/shared'
import { insertRows } from './bulk'

const STEP_MS = 5 * 60 * 1000
const DAYS = 7

/**
 * Seeds 7 days of readings in 5-minute steps, up to `now`, as one fast bulk
 * insert, and fills `latest_readings` with the newest value of every series.
 */
export async function seedReadings(pool: Queryable, now: Date): Promise<number> {
  const sources: string[] = [
    ...getStations().map((station) => station.id),
    ...getSites().map((site) => site.id),
  ]
  const series: { sourceId: string; metric: Metric }[] = []
  for (const sourceId of sources) {
    for (const metric of metricsForSource(sourceId)) series.push({ sourceId, metric })
  }

  const nowAligned = Math.floor(now.getTime() / STEP_MS) * STEP_MS
  const startMs = nowAligned - DAYS * 86_400_000

  // Generate in day-sized batches and insert, so memory stays small.
  const batchMs = 86_400_000
  let count = 0
  for (let batchStart = startMs; batchStart <= nowAligned; batchStart += batchMs) {
    const batchEnd = Math.min(batchStart + batchMs - STEP_MS, nowAligned)
    const rows: [Date, string, string, number][] = []
    for (let t = batchStart; t <= batchEnd; t += STEP_MS) {
      const at = new Date(t)
      for (const { sourceId, metric } of series) {
        rows.push([at, sourceId, metric, readingValue(sourceId, metric, at)])
      }
    }
    await insertRows(pool, 'readings', ['time', 'source_id', 'metric', 'value'], rows, 8000, true)
    count += rows.length
  }

  // Newest value of every series, for fast "current" lookups.
  const latestRows: [string, string, number, Date][] = []
  const lastAt = new Date(nowAligned)
  for (const { sourceId, metric } of series) {
    latestRows.push([sourceId, metric, readingValue(sourceId, metric, lastAt), lastAt])
  }
  // Upsert, so a simulator tick that wrote a fresher value meanwhile cannot clash.
  await pool.query(
    `INSERT INTO latest_readings (source_id, metric, value, time) VALUES ${latestRows
      .map((_, i) => `($${i * 4 + 1}, $${i * 4 + 2}, $${i * 4 + 3}, $${i * 4 + 4})`)
      .join(', ')}
     ON CONFLICT (source_id, metric) DO UPDATE SET value = EXCLUDED.value, time = EXCLUDED.time`,
    latestRows.flat(),
  )
  return count
}