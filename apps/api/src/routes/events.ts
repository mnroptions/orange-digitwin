import type { Hono } from 'hono'
import { z } from 'zod'
import { parseQuery } from '../http/validate'
import { singleFlight } from '../http/singleflight'
import type { AppEnv } from '../http/env'
import type { RouteDeps } from './deps'

const eventsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(30).default(12),
})

interface EventRow {
  kind: 'gate' | 'ticket' | 'alert'
  at: Date
  station_id: string | null
  station_name: string | null
  direction: string | null
  from_name: string | null
  to_name: string | null
  amount: number | null
  metric: string | null
  value: number | null
}

const EVENTS_SQL = `
  SELECT * FROM (
    SELECT 'gate' AS kind, ge.time AS at, ge.station_id, st.name AS station_name,
           ge.direction, NULL::text AS from_name, NULL::text AS to_name,
           NULL::int AS amount, NULL::text AS metric, NULL::float AS value
    FROM gate_events ge
    LEFT JOIN stations st ON st.id = ge.station_id
    WHERE ge.result IN ('entered', 'exited')
    ORDER BY ge.time DESC
    LIMIT $2
  ) gate_part
  UNION ALL
  SELECT * FROM (
    SELECT 'ticket' AS kind, t.bought_at AS at, t.from_station AS station_id, fs.name AS station_name,
           NULL::text AS direction, fs.name AS from_name, ts.name AS to_name,
           t.amount, NULL::text AS metric, NULL::float AS value
    FROM tickets t
    LEFT JOIN stations fs ON fs.id = t.from_station
    LEFT JOIN stations ts ON ts.id = t.to_station
    ORDER BY t.bought_at DESC
    LIMIT $2
  ) ticket_part
  UNION ALL
  SELECT * FROM (
    SELECT 'alert' AS kind, a.created_at AS at, a.source_id AS station_id,
           COALESCE(st.name, si.name) AS station_name,
           NULL::text AS direction, NULL::text AS from_name, NULL::text AS to_name,
           NULL::int AS amount, a.metric, a.value
    FROM alerts a
    LEFT JOIN stations st ON st.id = a.source_id
    LEFT JOIN sites si ON si.id = a.source_id
    ORDER BY a.created_at DESC
    LIMIT $3
  ) alert_part
  ORDER BY at DESC
  LIMIT $1`

/**
 * The city's live pulse for the dashboard: the newest gate passages, ticket
 * sales and alerts, merged newest first. Each source has its own indexed
 * ORDER BY … LIMIT subquery, so the whole feed costs three index scans.
 * Public — it carries station names and amounts, never user data.
 */
export function registerEventRoutes(app: Hono<AppEnv>, deps: RouteDeps): void {
  app.get('/api/events', async (c) => {
    const q = parseQuery(eventsQuerySchema, c.req.query())
    const body = await singleFlight(`events:${q.limit}`, async () => {
      const res = await deps.pool.query<EventRow>(EVENTS_SQL, [q.limit, q.limit, Math.max(4, Math.ceil(q.limit / 2))])
      return {
        events: res.rows.map((row) => ({
          kind: row.kind,
          at: row.at.toISOString(),
          stationId: row.station_id,
          stationName: row.station_name,
          direction: row.direction,
          fromName: row.from_name,
          toName: row.to_name,
          amount: row.amount === null ? null : Number(row.amount),
          metric: row.metric,
          value: row.value === null ? null : Number(row.value),
        })),
      }
    })
    return c.json(body)
  })
}