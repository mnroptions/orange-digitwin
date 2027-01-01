import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Hono } from 'hono'
import { LIVE_CHANNEL } from '@twin/shared'
import type { AppEnv } from '../http/env'
import { createLiveHub, type LiveHub } from '../live/hub'
import { createTestDatabase, dropTestDatabase, type TestDatabase } from '../test/db'
import { createTestApp, signIn } from '../test/helpers'

const TAG = 'livetest'

let db: TestDatabase
let hub: LiveHub
let app: Hono<AppEnv>
let operatorCookie: string

beforeAll(async () => {
  db = await createTestDatabase(TAG)
  hub = createLiveHub(db.connectionString)
  app = createTestApp(db, { liveHub: hub })
  operatorCookie = (await signIn(app, 'demoadmin', 'demoadmin')) ?? ''
}, 60_000)

afterAll(async () => {
  await hub.stop()
  await dropTestDatabase(db, TAG)
}, 30_000)

/** Reads chunks until the accumulated text satisfies `predicate`. */
async function readUntil(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  decoder: TextDecoder,
  predicate: (text: string) => boolean,
  timeoutMs: number,
): Promise<string> {
  let collected = ''
  const deadline = Date.now() + timeoutMs
  while (!predicate(collected)) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) throw new Error(`Timed out waiting for chunk; got: ${collected.slice(0, 300)}`)
    const chunk = await Promise.race([
      reader.read(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('chunk read timed out')), remaining)),
    ])
    if (chunk.done === true) throw new Error(`Stream ended before the condition was met; got: ${collected.slice(0, 300)}`)
    collected += decoder.decode(chunk.value, { stream: true })
  }
  return collected
}

/** Waits until the hub's LISTEN connection shows up in pg_stat_activity. */
async function waitForListenConnection(target: TestDatabase): Promise<void> {
  const client = new pg.Client({ connectionString: target.connectionString })
  await client.connect()
  try {
    for (let attempt = 0; attempt < 50; attempt++) {
      const res = await client.query(
        `SELECT count(*)::int AS n FROM pg_stat_activity
         WHERE datname = current_database() AND query ILIKE 'LISTEN%' AND state = 'idle'`,
      )
      if (res.rows[0].n >= 1) return
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    throw new Error('The live hub never opened its LISTEN connection')
  } finally {
    await client.end()
  }
}

describe('live SSE endpoint', () => {
  it('refuses anonymous clients', async () => {
    const res = await app.request('/api/live')
    expect(res.status).toBe(401)
    expect((await res.json()).error).toBe('Sign in required')
  })

  it('streams readings first and forwards simulator alerts', async () => {
    const res = await app.request('/api/live', { headers: { cookie: operatorCookie } })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/event-stream')

    const reader = res.body?.getReader()
    expect(reader).toBeDefined()
    if (reader === undefined) return

    const decoder = new TextDecoder()
    try {
      const firstChunk = await readUntil(reader, decoder, (text) => text.includes('event: readings'), 8000)
      expect(firstChunk).toContain('"values"')

      await waitForListenConnection(db)

      const alert = {
        id: '11111111-1111-1111-1111-111111111111',
        sourceId: 'station-1',
        metric: 'passengers',
        value: 999,
        threshold: 800,
        createdAt: new Date().toISOString(),
      }
      const notifier = new pg.Client({ connectionString: db.connectionString })
      await notifier.connect()
      try {
        await notifier.query('SELECT pg_notify($1, $2)', [LIVE_CHANNEL, JSON.stringify({ type: 'alert', alert })])
        const withAlert = await readUntil(reader, decoder, (text) => text.includes('event: alert'), 8000)
        expect(withAlert).toContain('"sourceId":"station-1"')
        expect(withAlert).toContain('"value":999')
      } finally {
        await notifier.end()
      }
    } finally {
      await reader.cancel()
    }
  }, 30_000)
})