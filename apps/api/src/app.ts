import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { serveStatic } from '@hono/node-server/serve-static'
import { methodNotAllowed } from 'hono/method-not-allowed'
import { config } from './config'
import type { Queryable } from './db/client'
import { getPool } from './db/client'
import { HttpError } from './http/errors'
import type { AppEnv } from './http/env'
import { sessionGate } from './auth/session'
import { cacheControl } from './middleware/cache'
import { bodyTooLarge, originGuard, securityHeaders } from './middleware/security'
import type { LiveHub } from './live/hub'
import { createLiveHub } from './live/hub'
import { runSeed } from './seed'
import { registerAdminRoutes } from './routes/admin'
import { registerAlertRoutes } from './routes/alerts'
import { registerAuthRoutes } from './routes/auth'
import type { RouteDeps } from './routes/deps'
import { registerEventRoutes } from './routes/events'
import { registerFlowRoutes } from './routes/flow'
import { registerGateRoutes } from './routes/gates'
import { registerLiveRoutes } from './routes/live'
import { registerMarketRoutes } from './routes/market'
import { registerPlanningRoutes } from './routes/planning'
import { registerReadingRoutes } from './routes/readings'
import { registerRevenueRoutes } from './routes/revenue'
import { registerSettingRoutes } from './routes/settings'
import { registerStatsRoutes } from './routes/stats'
import { registerStationRoutes } from './routes/stations'
import { registerTicketRoutes } from './routes/tickets'
import { registerTrainRoutes } from './routes/trains'
import { registerWalletRoutes } from './routes/wallet'

export interface AppOptions {
  /** Reports whether the database answers; defaults to always healthy. */
  healthCheck?: () => boolean | Promise<boolean>
  /** Directory with the built web app, if any. */
  webRoot?: string
  /** Connection pool for all queries; defaults to the global pool. */
  pool?: Queryable
  /** Whether the session cookie carries the Secure flag. */
  cookieSecure?: boolean
  /** Whether X-Forwarded-* headers are trusted for the client address. */
  trustProxy?: boolean
  /** The live event hub for the SSE endpoint. */
  liveHub?: LiveHub
  /** What the admin reset runs; tests replace it to stay fast. */
  resetRunner?: () => Promise<void>
}

/**
 * The Hono app: security middleware, the REST API, the SSE live stream, the
 * health check, the static web app, JSON errors for every failure mode.
 */
export function createApp(options: AppOptions = {}): Hono<AppEnv> {
  const app = new Hono<AppEnv>()
  const healthCheck = options.healthCheck ?? (() => true)
  const webRoot = options.webRoot
  const pool = options.pool ?? getPool()
  const cookieSecure = options.cookieSecure ?? config.cookieSecure
  const trustProxy = options.trustProxy ?? config.trustProxy
  const liveHub = options.liveHub ?? createLiveHub()
  const resetRunner = options.resetRunner ?? (() => runSeed(pool))
  const indexHtml =
    webRoot !== undefined && existsSync(join(webRoot, 'index.html'))
      ? readFileSync(join(webRoot, 'index.html'), 'utf-8')
      : null

  // Every error leaves as JSON { error }, never a stack trace or internals.
  app.onError((err, c) => {
    if (err instanceof HttpError)
      return c.json({ error: err.message }, err.status as ContentfulStatusCode)
    if (err instanceof HTTPException) {
      const status = (err.status >= 400 && err.status < 600 ? err.status : 500) as ContentfulStatusCode
      const message = status === 413 ? 'Request body too large' : 'Request failed'
      return c.json({ error: message }, status)
    }
    console.error('Unhandled error:', err instanceof Error ? err.stack ?? String(err) : String(err))
    return c.json({ error: 'Internal server error' }, 500)
  })

  app.use('*', securityHeaders())
  app.use('*', cacheControl())

  app.get('/api/health', async (c) => {
    const healthy = await healthCheck()
    if (!healthy) return c.json({ error: 'Database is not reachable' }, 503)
    return c.json({ ok: true })
  })

  app.use('/api/*', bodyTooLarge)
  app.use('/api/*', originGuard(trustProxy))
  app.use('/api/*', sessionGate(pool))

  if (webRoot !== undefined && existsSync(webRoot)) {
    app.use('*', serveStatic({ root: webRoot }))
  }

  const deps: RouteDeps = { pool, cookieSecure, trustProxy, liveHub, resetRunner }
  registerAuthRoutes(app, deps)
  registerStationRoutes(app, deps)
  registerReadingRoutes(app, deps)
  registerTrainRoutes(app, deps)
  registerPlanningRoutes(app, deps)
  registerTicketRoutes(app, deps)
  registerWalletRoutes(app, deps)
  registerGateRoutes(app, deps)
  registerFlowRoutes(app, deps)
  registerMarketRoutes(app, deps)
  registerRevenueRoutes(app, deps)
  registerStatsRoutes(app, deps)
  registerEventRoutes(app, deps)
  registerAlertRoutes(app, deps)
  registerSettingRoutes(app, deps)
  registerAdminRoutes(app, deps)
  registerLiveRoutes(app, deps)

  app.use(
    methodNotAllowed({
      app,
      onMethodNotAllowed: (c, methods) => {
        const allow = { Allow: methods.join(', ') }
        if (c.req.path.startsWith('/api')) return c.json({ error: 'Method not allowed' }, 405, allow)
        return c.text('Method Not Allowed', 405, allow)
      },
    }),
  )

  app.notFound((c) => {
    if (c.req.path.startsWith('/api')) return c.json({ error: 'Not found' }, 404)
    if (indexHtml !== null) return c.html(indexHtml)
    return c.json({ error: 'Not found' }, 404)
  })

  return app
}