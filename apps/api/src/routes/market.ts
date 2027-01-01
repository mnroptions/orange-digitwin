import type { Hono } from 'hono'
import { singleFlight } from '../http/singleflight'
import type { AppEnv } from '../http/env'
import type { RouteDeps } from './deps'

interface MarketBody {
  /** The twelve most recent ticket trades, anonymised: no user id, station pair and fare only. */
  trades: Array<{ from: string; to: string; amount: number; at: string }>
  /** Per-hour trade count and average fare for the India day, for the price history. */
  history: Array<{ hour: number; trades: number; avg: number }>
}

/**
 * Market pulse for the resale market: the latest simulated trades and the
 * fare history of the day. The trades query rides the tickets(bought_at)
 * index; the history aggregates over the India day only.
 */
async function computeMarket(pool: RouteDeps['pool']): Promise<MarketBody> {
  const tradesRes = await pool.query<{ from_station: string; to_station: string; amount: number; bought_at: Date }>(
    `SELECT from_station, to_station, amount, bought_at
     FROM tickets
     ORDER BY bought_at DESC
     LIMIT 12`,
  )
  const historyRes = await pool.query<{ hour: number; trades: number; avg: number }>(
    `SELECT EXTRACT(HOUR FROM bought_at AT TIME ZONE 'Asia/Kolkata')::int AS hour,
            count(*)::int AS trades,
            round(avg(amount))::int AS avg
     FROM tickets
     WHERE bought_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'
     GROUP BY 1
     ORDER BY 1`,
  )
  return {
    trades: tradesRes.rows.map((row) => ({
      from: row.from_station,
      to: row.to_station,
      amount: row.amount,
      at: row.bought_at.toISOString(),
    })),
    history: historyRes.rows.map((row) => ({ hour: row.hour, trades: row.trades, avg: row.avg })),
  }
}

export function registerMarketRoutes(app: Hono<AppEnv>, deps: RouteDeps): void {
  const { pool } = deps

  app.get('/api/market', async (c) => {
    return c.json(await singleFlight('market', () => computeMarket(pool)))
  })
}