import type { Hono } from 'hono'
import { startOfIndiaDay } from '@twin/shared'
import type { AppEnv } from '../http/env'
import type { RouteDeps } from './deps'

interface StatsRow {
  sold: number
  amount: number
  refunded: number
}

/**
 * Today's ticket figures for the dashboard: how many tickets have been sold
 * since the start of the India day, the sum of their amounts and how many
 * were refunded. Public — like the station and alert lists, it carries no
 * private data.
 */
export function registerStatsRoutes(app: Hono<AppEnv>, deps: RouteDeps): void {
  app.get('/api/stats', async (c) => {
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
    return c.json({ today: { sold: row.sold, amount: row.amount, refunded: row.refunded } })
  })
}