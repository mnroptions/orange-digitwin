import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@twin/shared'
import { config } from '../config'
import { mulberry32 } from '../seed/prng'
import { createTestDatabase, dropTestDatabase, type TestDatabase } from '../test/db'
import { loadLastResetDay, runSeed } from '../seed'
import { indiaDayKey } from './nightly'
import { simulateTick, type SimState } from './index'

const TAG = 'simticktest'

let db: TestDatabase

/** A state that never triggers the nightly reset, mirroring the simulator's start state. */
function makeState(): SimState {
  return {
    settings: { ...DEFAULT_SETTINGS },
    openAlertKeys: new Set(),
    activeTickets: [],
    lastResetDay: indiaDayKey(new Date()),
    lastReadingMs: Math.floor(Date.now() / config.simIntervalMs) * config.simIntervalMs,
    rand: mulberry32(7),
  }
}

/** A moment at `minutes` past India midnight on the given India day. */
function atIndiaMinutes(day: string, minutes: number): Date {
  const [y, m, d] = day.split('-').map(Number)
  const ist = Date.UTC(y, m - 1, d, 0, 0, 0) - 330 * 60_000
  return new Date(ist + minutes * 60_000)
}

/** How many tickets the database holds right now. */
async function ticketCount(): Promise<number> {
  const res = await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM tickets`)
  return res.rows[0]?.n ?? -1
}

beforeAll(async () => {
  db = await createTestDatabase(TAG)
}, 60_000)

afterAll(async () => {
  await dropTestDatabase(db, TAG)
}, 30_000)

describe('simulator tick', () => {
  it('sees the current settings row on every tick', async () => {
    const state = makeState()
    await db.pool.query(`UPDATE settings SET traffic_high = 42 WHERE id = true`)
    await simulateTick(db.pool, state, 15)
    expect(state.settings.trafficHigh).toBe(42)
    // A second tick right after must see the change again, not a minute-old cache:
    // a lowered limit has to reach the alert planning within one interval.
    await db.pool.query(`UPDATE settings SET traffic_high = 99 WHERE id = true`)
    await simulateTick(db.pool, state, 15)
    expect(state.settings.trafficHigh).toBe(99)
  }, 60_000)

  it('sees alert keys opened in the database between ticks', async () => {
    const state = makeState()
    await db.pool.query(
      `INSERT INTO alerts (id, source_id, metric, value, threshold, status, created_at)
       VALUES ($1, 'zz-test-source', 'pm25', 90, 85, 'open', now())`,
      [randomUUID()],
    )
    await simulateTick(db.pool, state, 15)
    expect(state.openAlertKeys.has('zz-test-source|pm25')).toBe(true)
  }, 60_000)

  it('does not reset again after a restart inside the nightly window', async () => {
    // A reset at 03:00 records its day; a simulator restarted at 03:20 reads that day
    // back from the database and must not reset a second time.
    const state = makeState()
    state.rand = () => 1
    await simulateTick(db.pool, state, 30, atIndiaMinutes('2026-06-16', 180))
    expect(state.lastResetDay).toBe('20260616')
    expect(await loadLastResetDay(db.pool)).toBe('20260616')

    await db.pool.query('DELETE FROM tickets')
    const restarted = makeState()
    restarted.rand = () => 1
    restarted.lastResetDay = await loadLastResetDay(db.pool)
    await simulateTick(db.pool, restarted, 30, atIndiaMinutes('2026-06-16', 200))
    expect(await ticketCount()).toBe(0)
  }, 60_000)

  it('does not reset a database that was seeded inside the nightly window', async () => {
    // A fresh database seeded at 03:10 records the day, so the first tick of the
    // restarted simulator does not wipe it right away.
    await runSeed(db.pool, { resetDay: indiaDayKey(atIndiaMinutes('2026-06-16', 190)) })
    await db.pool.query('DELETE FROM tickets')
    const restarted = makeState()
    restarted.rand = () => 1
    restarted.lastResetDay = await loadLastResetDay(db.pool)
    await simulateTick(db.pool, restarted, 30, atIndiaMinutes('2026-06-16', 192))
    expect(await ticketCount()).toBe(0)
  }, 60_000)
})