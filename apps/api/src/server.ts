import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { config } from './config'
import { createApp } from './app'
import { closePool, databaseHealthy } from './db/client'
import { createLiveHub } from './live/hub'

const here = path.dirname(fileURLToPath(import.meta.url))
const webRoot = path.resolve(here, '..', '..', 'web', 'dist')

const liveHub = createLiveHub()
const app = createApp({ healthCheck: databaseHealthy, webRoot, liveHub })

const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`Orange DigiTwin listening on http://127.0.0.1:${info.port}`)
})

void liveHub.start().catch((error: unknown) => {
  console.error(`Live hub failed to start: ${error instanceof Error ? error.message : String(error)}`)
})

let closing = false
const shutdown = (): void => {
  if (closing) return
  closing = true

  // Safety net: if a connection refuses to end, the process still exits.
  const forceExit = setTimeout(() => {
    console.error('Shutdown timed out, forcing exit')
    process.exit(1)
  }, 10_000)
  forceExit.unref()

  void (async () => {
    try {
      // End every SSE stream first, so server.close() can complete.
      await liveHub.stop()
      const withCloseAll = server as unknown as { closeAllConnections?: () => void }
      withCloseAll.closeAllConnections?.()
      await new Promise<void>((resolve) => {
        server.close(() => resolve())
      })
      await closePool()
      clearTimeout(forceExit)
      process.exit(0)
    } catch (error) {
      console.error(`Shutdown failed: ${error instanceof Error ? error.message : String(error)}`)
      process.exit(1)
    }
  })()
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)