import type { Hono } from 'hono'
import { atQuerySchema, toIndiaIso, trainsAt } from '@twin/shared'
import { HttpError } from '../http/errors'
import { parseQuery } from '../http/validate'
import type { AppEnv } from '../http/env'
import type { RouteDeps } from './deps'

export function registerTrainRoutes(app: Hono<AppEnv>, _deps: RouteDeps): void {
  app.get('/api/trains', (c) => {
    const q = parseQuery(atQuerySchema, c.req.query())
    const at = new Date()
    if (q.at !== undefined) {
      const parsed = new Date(q.at)
      if (Number.isNaN(parsed.getTime())) throw new HttpError(400, 'Invalid at')
      at.setTime(parsed.getTime())
    }
    return c.json({ at: toIndiaIso(at), trains: trainsAt(at) })
  })
}