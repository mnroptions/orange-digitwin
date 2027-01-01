import type { Hono } from 'hono'
import { startOfIndiaDay } from '@twin/shared'
import { singleFlight } from '../http/singleflight'
import type { AppEnv } from '../http/env'
import type { RouteDeps } from './deps'

interface StatsRow {
  sold: number
  amount: number
  refunded: number
}

interface SeriesRow {
  bucket: Date
  v: number | string
}

/** One point of an hourly trend: ISO time and value. */
interface SeriesPoint {
  t: string
  v: number
}

/** Hourly buckets over the last 24 hours; pg returns numerics as strings, so Number() each. */
async function series(pool: RouteDeps['pool'], sql: string, since: Date): Promise<SeriesPoint[]> {
  const res = await pool.query<SeriesRow>(sql, [since])
  return res.rows.map((row) => ({ t: row.bucket.toISOString(), v: Number(row.v) }))
}

/**
 * Today's ticket figures for the dashboard: how many tickets have been sold
 * since the start of the India day, the sum of their amounts and how many
 * were refunded — plus an hourly trend for each dashboard tile, so the tiles
 * can draw a sparkline. Public — like the station and alert lists, it
 * carries no private data.
 */
export function registerStatsRoutes(app: Hono<AppEnv>, deps: RouteDeps): void {
  app.get('/api/stats', async (c) => {
    const body = await singleFlight('stats', async () => {
      const res = await deps.pool.query<StatsRow>(
        `SELECT
           COUNT(*) FILTER (WHERE status <> 'refunded')::int AS sold,
           COALESCE(SUM(amount) FILTER (WHERE status <> 'refunded'), 0)::int AS amount,
           COUNT(*) FILTER (WHERE status = 'refunded')::int AS refunded
         FROM tickets
         WHERE bought_at >= $1`,
        [startOfIndiaDay(new Date())],
      )
      const row = res.rows[0]
      const dayAgo = new Date(Date.now() - 24 * 3600 * 1000)
      const [passengers, tickets, alerts, pm25, power] = await Promise.all([
        series(
          deps.pool,
          `SELECT date_trunc('hour', time) AS bucket, SUM(value)::float AS v
           FROM readings WHERE metric = 'passengers' AND time >= $1 GROUP BY 1 ORDER BY 1`,
          dayAgo,
        ),
        series(
          deps.pool,
          `SELECT date_trunc('hour', bought_at) AS bucket, COUNT(*)::float AS v
           FROM tickets WHERE bought_at >= $1 AND status <> 'refunded' GROUP BY 1 ORDER BY 1`,
          startOfIndiaDay(new Date()),
        ),
        series(
          deps.pool,
          `SELECT date_trunc('hour', created_at) AS bucket, COUNT(*)::float AS v
           FROM alerts WHERE created_at >= $1 GROUP BY 1 ORDER BY 1`,
          dayAgo,
        ),
        series(
          deps.pool,
          `SELECT date_trunc('hour', time) AS bucket, AVG(value)::float AS v
           FROM readings WHERE metric = 'pm25' AND time >= $1 GROUP BY 1 ORDER BY 1`,
          dayAgo,
        ),
        series(
          deps.pool,
          `SELECT date_trunc('hour', time) AS bucket, SUM(value)::float AS v
           FROM readings WHERE metric = 'power_kw' AND time >= $1 GROUP BY 1 ORDER BY 1`,
          dayAgo,
        ),
      ])
      return {
        today: { sold: row.sold, amount: row.amount, refunded: row.refunded },
        series: { passengers, tickets, alerts, pm25, power },
      }
    })
    return c.json(body)
  })
}