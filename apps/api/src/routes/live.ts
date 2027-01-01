import type { Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import type { LiveNotification } from '@twin/shared'
import type { AppEnv } from '../http/env'
import type { RouteDeps } from './deps'

/** The live stream sends a fresh reading snapshot and a comment this often. */
const SNAPSHOT_INTERVAL_MS = 15_000

export function registerLiveRoutes(app: Hono<AppEnv>, deps: RouteDeps): void {
  const { pool, liveHub } = deps

  app.get('/api/live', (c) => {
    return streamSSE(c, async (stream) => {
      let finished = false
      let timer: NodeJS.Timeout | null = null
      let unsubscribe = () => {}
      let resolveDone: () => void = () => {}
      const done = new Promise<void>((resolve) => {
        resolveDone = resolve
      })

      const sendReadings = async (): Promise<void> => {
        if (finished) return
        const res = await pool.query<{ source_id: string; metric: string; value: number }>(
          `SELECT source_id, metric, value FROM latest_readings ORDER BY source_id, metric`,
        )
        if (finished) return
        const values = res.rows.map((row) => ({ sourceId: row.source_id, metric: row.metric, value: Number(row.value) }))
        await stream.writeSSE({ event: 'readings', data: JSON.stringify({ at: new Date().toISOString(), values }) })
      }

      const finish = (): void => {
        if (finished) return
        finished = true
        if (timer !== null) {
          clearInterval(timer)
          timer = null
        }
        unsubscribe()
        void stream.close()
        resolveDone()
      }

      // The client disconnecting ends the stream.
      stream.onAbort(finish)

      const onNotification = (notification: LiveNotification): void => {
        if (finished || notification.type !== 'alert') return
        void stream.writeSSE({ event: 'alert', data: JSON.stringify({ alert: notification.alert }) })
      }

      unsubscribe = liveHub.subscribe({ notify: onNotification, close: finish })

      await sendReadings()
      timer = setInterval(() => {
        void stream.write(': ping\n\n')
        void sendReadings()
      }, SNAPSHOT_INTERVAL_MS)

      await done
    })
  })
}