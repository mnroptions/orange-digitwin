import type { Hono } from 'hono'
import { flowQuerySchema } from '@twin/shared'
import { parseQuery } from '../http/validate'
import { singleFlight } from '../http/singleflight'
import type { AppEnv } from '../http/env'
import type { RouteDeps } from './deps'

interface FlowBody {
  stations: Array<{ id: string; entries: number; exits: number }>
  pairs: Array<{ from: string; to: string; count: number }>
  trains: Array<{ trainId: string; line: string; departs: string; sold: number; places: number }>
  /** Gate events per hour of the India day across the whole window, for the day slider. */
  byHour: Array<{ hour: number; count: number }>
}

/** `AND EXTRACT(HOUR ...) = $n` over a gate event alias, for the day replay filter. */
function hourFilter(alias: string, paramIndex: number): string {
  return `AND EXTRACT(HOUR FROM ${alias}.time AT TIME ZONE 'Asia/Kolkata') = $${paramIndex}::int`
}

/**
 * Station flow: entries and exits per station, the twenty strongest station
 * pairs, and the trains with the most sold places. `hour` narrows the gate
 * events to one hour of the India day, so the day slider can replay the day.
 */
async function computeFlow(pool: RouteDeps['pool'], hours: number, hour: number | undefined): Promise<FlowBody> {
  const since = new Date(Date.now() - hours * 3600_000)
  const params: Array<unknown> = hour === undefined ? [since] : [since, hour]
  const stationsRes = await pool.query<{ id: string; entries: number; exits: number }>(
    `SELECT s.id,
            count(*) FILTER (WHERE ge.direction = 'enter' AND ge.result = 'entered')::int AS entries,
            count(*) FILTER (WHERE ge.direction = 'exit' AND ge.result = 'exited')::int AS exits
     FROM stations s
     LEFT JOIN gate_events ge
       ON ge.station_id = s.id AND ge.time >= $1 ${hour === undefined ? '' : hourFilter('ge', 2)}
     GROUP BY s.id
     ORDER BY s.id`,
    params,
  )
  const pairsRes = await pool.query<{ from_station: string; to_station: string; trips: number }>(
    `SELECT e1.station_id AS from_station, e2.station_id AS to_station, count(*)::int AS trips
     FROM gate_events e1
     JOIN gate_events e2
       ON e2.ticket_id = e1.ticket_id
      AND e2.direction = 'exit' AND e2.result = 'exited' AND e2.time >= e1.time
     WHERE e1.direction = 'enter' AND e1.result = 'entered' AND e1.time >= $1 ${hour === undefined ? '' : hourFilter('e1', 2)}
     GROUP BY 1, 2
     ORDER BY trips DESC, 1, 2
     LIMIT 20`,
    params,
  )
  const trainsRes = await pool.query<{ train_id: string; line: string; first_depart: Date; sold: number; places: number }>(
    `SELECT tp.train_id,
            (SELECT max(tl.line) FROM ticket_legs tl WHERE tl.train_id = tp.train_id AND tl.departs >= $1) AS line,
            (SELECT min(tl.departs) FROM ticket_legs tl WHERE tl.train_id = tp.train_id AND tl.departs >= $1) AS first_depart,
            tp.sold,
            (SELECT tickets_per_train FROM settings WHERE id = true) AS places
     FROM train_places tp
     WHERE tp.train_id IN (SELECT train_id FROM ticket_legs WHERE departs >= $1)
     ORDER BY tp.sold DESC, tp.train_id
     LIMIT 40`,
    [since],
  )
  const byHourRes = await pool.query<{ hour: number; count: number }>(
    `SELECT EXTRACT(HOUR FROM time AT TIME ZONE 'Asia/Kolkata')::int AS hour, count(*)::int AS count
     FROM gate_events
     WHERE time >= $1
     GROUP BY 1
     ORDER BY 1`,
    [since],
  )
  return {
    stations: stationsRes.rows.map((row) => ({ id: row.id, entries: row.entries, exits: row.exits })),
    pairs: pairsRes.rows.map((row) => ({ from: row.from_station, to: row.to_station, count: row.trips })),
    trains: trainsRes.rows
      .filter((row) => row.line !== null)
      .map((row) => ({ trainId: row.train_id, line: row.line, departs: row.first_depart?.toISOString() ?? '', sold: row.sold, places: row.places })),
    byHour: byHourRes.rows.map((row) => ({ hour: row.hour, count: row.count })),
  }
}

export function registerFlowRoutes(app: Hono<AppEnv>, deps: RouteDeps): void {
  const { pool } = deps

  app.get('/api/flow', async (c) => {
    const q = parseQuery(flowQuerySchema, c.req.query())
    return c.json(await singleFlight(`flow:${q.hours}:${q.hour ?? 'all'}`, () => computeFlow(pool, q.hours, q.hour)))
  })
}