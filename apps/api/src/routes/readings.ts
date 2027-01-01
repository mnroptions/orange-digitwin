import type { Hono } from 'hono'
import { metricsForSource, isSiteId, isStationId, readingsQuerySchema } from '@twin/shared'
import { HttpError } from '../http/errors'
import { parseQuery } from '../http/validate'
import type { AppEnv } from '../http/env'
import type { RouteDeps } from './deps'

const MAX_POINTS = 5000
const DAY_MS = 24 * 3600 * 1000

interface Point {
  t: Date
  v: number
}

/** Evenly spreads rows to at most `maxPoints`, keeping the first and the last. */
function sample(rows: Point[], maxPoints: number): Point[] {
  if (rows.length <= maxPoints) return rows
  const stride = Math.ceil(rows.length / maxPoints)
  const picked: Point[] = []
  for (let i = 0; i < rows.length; i += stride) picked.push(rows[i])
  return picked
}

export function registerReadingRoutes(app: Hono<AppEnv>, deps: RouteDeps): void {
  const { pool } = deps

  app.get('/api/readings', async (c) => {
    const q = parseQuery(readingsQuerySchema, c.req.query())

    if (!isStationId(q.source) && !isSiteId(q.source)) {
      throw new HttpError(400, 'Unknown source')
    }
    if (!metricsForSource(q.source).includes(q.metric)) {
      throw new HttpError(400, 'Metric does not belong to this source')
    }

    const to = q.to !== undefined ? new Date(q.to) : new Date()
    if (Number.isNaN(to.getTime())) throw new HttpError(400, 'Invalid to')
    const from = q.from !== undefined ? new Date(q.from) : new Date(to.getTime() - DAY_MS)
    if (Number.isNaN(from.getTime())) throw new HttpError(400, 'Invalid from')
    if (from >= to) throw new HttpError(400, 'from must be before to')

    let rows: Point[]
    if (q.bucket === 'raw') {
      const res = await pool.query<{ time: Date; value: number }>(
        `SELECT time, value FROM readings
         WHERE source_id = $1 AND metric = $2 AND time >= $3 AND time <= $4
         ORDER BY time`,
        [q.source, q.metric, from, to],
      )
      rows = res.rows.map((row) => ({ t: row.time, v: Number(row.value) }))
    } else {
      const table = q.bucket === 'hour' ? 'readings_hourly' : 'readings_daily'
      const res = await pool.query<{ bucket: Date; avg_value: number }>(
        `SELECT bucket, avg_value FROM ${table}
         WHERE source_id = $1 AND metric = $2 AND bucket >= $3 AND bucket <= $4
         ORDER BY bucket`,
        [q.source, q.metric, from, to],
      )
      rows = res.rows.map((row) => ({ t: row.bucket, v: Number(row.avg_value) }))
    }

    const points = sample(rows, MAX_POINTS).map((row) => ({ t: row.t.toISOString(), v: row.v }))
    return c.json({ points })
  })
}