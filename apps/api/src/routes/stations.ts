import type { Hono } from 'hono'
import { departuresAt, readingValue } from '@twin/shared'
import type { AppEnv } from '../http/env'
import { HttpError } from '../http/errors'
import type { RouteDeps } from './deps'

interface StationRow {
  id: string
  name: string
  name_mr: string
  lines: string[]
  x: number
  y: number
  interchange: boolean
  passengers: number | null
  power_kw: number | null
}

interface SiteRow {
  id: string
  name: string
  x: number
  y: number
  pm25: number | null
  traffic: number | null
}

function stationJson(row: StationRow): Record<string, unknown> {
  return {
    id: row.id,
    name: row.name,
    nameMr: row.name_mr,
    lines: row.lines,
    x: row.x,
    y: row.y,
    interchange: row.interchange,
    passengers: row.passengers === null ? null : Number(row.passengers),
    power_kw: row.power_kw === null ? null : Number(row.power_kw),
  }
}

function siteJson(row: SiteRow): Record<string, unknown> {
  return {
    id: row.id,
    name: row.name,
    x: row.x,
    y: row.y,
    pm25: row.pm25 === null ? null : Number(row.pm25),
    traffic: row.traffic === null ? null : Number(row.traffic),
  }
}

export function registerStationRoutes(app: Hono<AppEnv>, deps: RouteDeps): void {
  const { pool } = deps

  app.get('/api/stations', async (c) => {
    const res = await pool.query<StationRow>(
      `SELECT s.id, s.name, s.name_mr, s.lines, s.x, s.y, s.interchange,
              pp.value AS passengers, pw.value AS power_kw
       FROM stations s
       LEFT JOIN latest_readings pp ON pp.source_id = s.id AND pp.metric = 'passengers'
       LEFT JOIN latest_readings pw ON pw.source_id = s.id AND pw.metric = 'power_kw'
       ORDER BY s.name`,
    )
    // Optional ?at= for replays: compute the same values the sim loop writes.
    const atParam = c.req.query('at')
    const at = atParam ? new Date(atParam) : null
    if (at !== null && Number.isNaN(at.getTime())) return c.json({ error: 'Invalid at' }, 400)
    const stations = res.rows.map((row) =>
      at === null
        ? stationJson(row)
        : stationJson({
            ...row,
            passengers: readingValue(row.id, 'passengers', at),
            power_kw: readingValue(row.id, 'power_kw', at),
          }),
    )
    return c.json({ stations })
  })

  app.get('/api/stations/:id', async (c) => {
    const id = c.req.param('id')
    const res = await pool.query<StationRow>(
      `SELECT s.id, s.name, s.name_mr, s.lines, s.x, s.y, s.interchange,
              pp.value AS passengers, pw.value AS power_kw
       FROM stations s
       LEFT JOIN latest_readings pp ON pp.source_id = s.id AND pp.metric = 'passengers'
       LEFT JOIN latest_readings pw ON pw.source_id = s.id AND pw.metric = 'power_kw'
       WHERE s.id = $1`,
      [id],
    )
    const row = res.rows[0]
    if (row === undefined) throw new HttpError(404, 'Station not found')
    return c.json({ station: stationJson(row), departures: departuresAt(id, new Date(), 5) })
  })

  app.get('/api/sites', async (c) => {
    const res = await pool.query<SiteRow>(
      `SELECT si.id, si.name, si.x, si.y,
              pm.value AS pm25, tr.value AS traffic
       FROM sites si
       LEFT JOIN latest_readings pm ON pm.source_id = si.id AND pm.metric = 'pm25'
       LEFT JOIN latest_readings tr ON tr.source_id = si.id AND tr.metric = 'traffic'
       ORDER BY si.name`,
    )
    return c.json({ sites: res.rows.map(siteJson) })
  })
}