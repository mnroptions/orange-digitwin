import type { Hono } from 'hono'
import { DEFAULT_SETTINGS, fareAmount, fareQuerySchema, journeysAt, journeysQuerySchema, routeLegs } from '@twin/shared'
import type { Queryable } from '../db/client'
import { HttpError } from '../http/errors'
import { parseQuery } from '../http/validate'
import type { AppEnv } from '../http/env'
import type { RouteDeps } from './deps'

/** The current per-train ticket cap, from the settings row. */
async function ticketsPerTrain(pool: Queryable): Promise<number> {
  const res = await pool.query<{ tickets_per_train: number }>(`SELECT tickets_per_train FROM settings WHERE id = true`)
  return res.rows[0]?.tickets_per_train ?? DEFAULT_SETTINGS.ticketsPerTrain
}

/** How many free places each of the given trains still has, from train_places. */
async function soldByTrain(pool: Queryable, trainIds: string[]): Promise<Map<string, number>> {
  const sold = new Map<string, number>()
  if (trainIds.length === 0) return sold
  const res = await pool.query<{ train_id: string; sold: number }>(
    `SELECT train_id, sold FROM train_places WHERE train_id = ANY($1)`,
    [trainIds],
  )
  for (const row of res.rows) sold.set(row.train_id, row.sold)
  return sold
}

/**
 * Planning endpoints: the fare between two stations, and the next journeys
 * with the free places left on every train of every journey.
 */
export function registerPlanningRoutes(app: Hono<AppEnv>, deps: RouteDeps): void {
  const { pool } = deps

  app.get('/api/fare', async (c) => {
    const q = parseQuery(fareQuerySchema, c.req.query())
    if (q.from === q.to) throw new HttpError(400, 'Stations must be different')
    const legs = routeLegs(q.from, q.to)
    if (legs === null) throw new HttpError(400, 'Unknown station')
    const km = Math.round(legs.reduce((sum, leg) => sum + leg.km, 0) * 1000) / 1000
    return c.json({ km, amount: fareAmount(km), legs: legs.length })
  })

  app.get('/api/journeys', async (c) => {
    const q = parseQuery(journeysQuerySchema, c.req.query())
    const at = q.at === undefined ? new Date() : new Date(q.at)
    if (Number.isNaN(at.getTime())) throw new HttpError(400, 'Invalid at')
    const journeys = journeysAt(q.from, q.to, at, 5)
    const cap = await ticketsPerTrain(pool)
    const trainIds = [...new Set(journeys.flatMap((journey) => journey.legs.map((leg) => leg.trainId)))]
    const sold = await soldByTrain(pool, trainIds)
    const json = journeys.map((journey) => ({
      legs: journey.legs.map((leg) => ({
        trainId: leg.trainId,
        line: leg.line,
        from: leg.from,
        to: leg.to,
        departs: leg.departs,
        arrives: leg.arrives,
      })),
      amount: journey.amount,
      // The free places on the fullest train of this journey.
      left: journey.legs.reduce((min, leg) => Math.min(min, Math.max(0, cap - (sold.get(leg.trainId) ?? 0))), cap),
    }))
    return c.json({ journeys: json })
  })
}