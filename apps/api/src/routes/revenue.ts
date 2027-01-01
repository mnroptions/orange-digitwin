import type { Hono } from 'hono'
import { hoursQuerySchema, toIndiaIso } from '@twin/shared'
import { requireRole } from '../auth/session'
import { parseQuery } from '../http/validate'
import { singleFlight } from '../http/singleflight'
import type { AppEnv } from '../http/env'
import type { RouteDeps } from './deps'

/** The departure stamp inside a train id, like orange-up-20261231-2045. */
const DEPARTURE_STAMP = /-(\d{8})-(\d{4})$/

/** The departure time of a train: from its id stamp, or the first sold leg. */
function trainDeparts(trainId: string, firstLeg: Date): string {
  const match = DEPARTURE_STAMP.exec(trainId)
  if (match === null) return toIndiaIso(firstLeg)
  const [, day, time] = match
  const iso = `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}T${time.slice(0, 2)}:${time.slice(2, 4)}:00+05:30`
  const parsed = new Date(iso)
  return Number.isNaN(parsed.getTime()) ? toIndiaIso(firstLeg) : toIndiaIso(parsed)
}

interface RevenueBody {
  total: number
  sold: number
  refunded: number
  byStation: Array<{ id: string; amount: number; sold: number }>
  byTrain: Array<{ trainId: string; line: string; departs: string; sold: number; places: number }>
  byHour: Array<{ t: string; amount: number }>
}

/**
 * Revenue for an operator: totals, per station, per train with the current
 * per-train place cap, and per hour. Refunds subtract from the total and from
 * every breakdown, so the station and hour amounts each add up to `total`.
 *
 * `sold` is a count of tickets, `total` and `refunded` are rupee amounts.
 */
async function computeRevenue(pool: RouteDeps['pool'], hours: number): Promise<RevenueBody> {
  const since = new Date(Date.now() - hours * 3600_000)
  const totalsRes = await pool.query<{ total: number; sold: number; refunded: number }>(
    `SELECT
       COALESCE(SUM(amount) FILTER (WHERE status <> 'refunded'), 0)::int
         - COALESCE(SUM(amount) FILTER (WHERE status = 'refunded'), 0)::int AS total,
       count(*) FILTER (WHERE status <> 'refunded')::int AS sold,
       COALESCE(SUM(amount) FILTER (WHERE status = 'refunded'), 0)::int AS refunded
     FROM tickets WHERE bought_at >= $1`,
    [since],
  )
  const totals = totalsRes.rows[0] ?? { total: 0, sold: 0, refunded: 0 }
  const stationsRes = await pool.query<{ id: string; amount: number; sold: number }>(
    `SELECT from_station AS id,
            COALESCE(SUM(amount) FILTER (WHERE status <> 'refunded'), 0)::int
              - COALESCE(SUM(amount) FILTER (WHERE status = 'refunded'), 0)::int AS amount,
            count(*) FILTER (WHERE status <> 'refunded')::int AS sold
     FROM tickets WHERE bought_at >= $1
     GROUP BY from_station
     ORDER BY id`,
    [since],
  )
  const trainsRes = await pool.query<{ train_id: string; line: string; first_leg: Date; sold: number }>(
    `SELECT tl.train_id, tl.line, min(tl.departs) AS first_leg, count(*)::int AS sold
     FROM ticket_legs tl JOIN tickets t ON t.id = tl.ticket_id
     WHERE t.bought_at >= $1 AND t.status <> 'refunded'
     GROUP BY tl.train_id, tl.line
     ORDER BY tl.train_id`,
    [since],
  )
  const capRes = await pool.query<{ tickets_per_train: number }>(`SELECT tickets_per_train FROM settings WHERE id = true`)
  const places = capRes.rows[0]?.tickets_per_train ?? 150
  const hoursRes = await pool.query<{ t: Date; amount: number }>(
    `SELECT date_trunc('hour', bought_at) AS t,
            COALESCE(SUM(amount) FILTER (WHERE status <> 'refunded'), 0)::int
              - COALESCE(SUM(amount) FILTER (WHERE status = 'refunded'), 0)::int AS amount
     FROM tickets WHERE bought_at >= $1
     GROUP BY 1
     ORDER BY 1`,
    [since],
  )
  return {
    total: totals.total,
    sold: totals.sold,
    refunded: totals.refunded,
    byStation: stationsRes.rows.map((row) => ({ id: row.id, amount: row.amount, sold: row.sold })),
    byTrain: trainsRes.rows.map((row) => ({
      trainId: row.train_id,
      line: row.line,
      departs: trainDeparts(row.train_id, row.first_leg),
      sold: row.sold,
      places,
    })),
    byHour: hoursRes.rows.map((row) => ({ t: toIndiaIso(row.t), amount: row.amount })),
  }
}

export function registerRevenueRoutes(app: Hono<AppEnv>, deps: RouteDeps): void {
  const { pool } = deps

  app.get('/api/revenue', requireRole('operator', 'superadmin'), async (c) => {
    const q = parseQuery(hoursQuerySchema, c.req.query())
    return c.json(await singleFlight(`revenue:${q.hours}`, () => computeRevenue(pool, q.hours)))
  })
}