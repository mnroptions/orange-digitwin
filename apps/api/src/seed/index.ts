import type pg from 'pg'
import { getPool } from '../db/client'
import type { Queryable } from '../db/client'
import { refreshTrainPlaces } from '../db/places'
import { indiaDayKey } from '../sim/nightly'
import { seedReference } from './reference'
import { seedUsers } from './users'
import { seedReadings } from './readings'
import { seedTickets } from './tickets'
import { seedAlerts } from './alerts'

/** All tables the seed fills, in truncate order. */
const SEED_TABLES = [
  'readings',
  'gate_events',
  'latest_readings',
  'alerts',
  'ticket_legs',
  'tickets',
  'train_places',
  'wallet_entries',
  'wallets',
  'sessions',
  'login_attempts',
  'audit_log',
  'users',
  'sites',
  'stations',
  'settings',
]

/**
 * Advisory lock key for the seed, so `npm run demo:reset` and the nightly
 * reset of the simulator can never interleave: the second run waits for the
 * first one to finish.
 */
export const SEED_LOCK_KEY = 7271001

/** Options of a seed run. */
export interface SeedOptions {
  /** India day (`YYYYMMDD`) recorded as the last reset; defaults to today. */
  resetDay?: string
}

/**
 * Fills the database with the demo dataset: reference data, the three demo
 * accounts, 7 days of readings, 20,000 tickets with legs and gate events,
 * and a few alerts. Re-runnable: everything is truncated first, and the day of
 * the reset is written in the same transaction, so a restarted simulator
 * cannot reset the demo data a second time in the same night. Runs on a
 * single connection under an advisory lock; the caller owns the pool.
 */
export async function runSeed(pool: Queryable = getPool(), options: SeedOptions = {}): Promise<void> {
  const resetDay = options.resetDay ?? indiaDayKey(new Date())
  const client = await (pool as pg.Pool).connect()
  try {
    await client.query('SELECT pg_advisory_lock($1::bigint)', [SEED_LOCK_KEY])
    try {
      await seedEverything(client, resetDay)
    } finally {
      await client.query('SELECT pg_advisory_unlock($1::bigint)', [SEED_LOCK_KEY])
    }
  } finally {
    client.release()
  }
}

/** True once the reference data is in place: a restart must not wipe a running demo. */
export async function isSeeded(pool: Queryable = getPool()): Promise<boolean> {
  const res = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM stations`)
  return (res.rows[0]?.n ?? 0) > 0
}

/** The day of the last reset, or null when the database was never reset or seeded. */
export async function loadLastResetDay(pool: Queryable = getPool()): Promise<string | null> {
  const res = await pool.query<{ last_reset_day: string | null }>(`SELECT last_reset_day FROM demo_reset WHERE id = true`)
  return res.rows[0]?.last_reset_day ?? null
}

/** Truncates every seeded table, refills it and records the reset day, in one transaction. */
async function seedEverything(pool: Queryable, resetDay: string): Promise<void> {
  const started = Date.now()
  await pool.query('BEGIN')
  try {
    await pool.query(`TRUNCATE ${SEED_TABLES.map((table) => `"${table}"`).join(', ')} RESTART IDENTITY CASCADE`)

    await seedReference(pool)
    const users = await seedUsers(pool)
    const now = new Date()
    const readings = await seedReadings(pool, now)
    const tickets = await seedTickets(pool, now)
    await refreshTrainPlaces(pool)
    const operator = users.find((user) => user.username === 'demoadmin') ?? users[0]
    const alerts = await seedAlerts(pool, now, operator)

    await pool.query(
      `INSERT INTO demo_reset (id, last_reset_day, updated_at) VALUES (true, $1, now())
       ON CONFLICT (id) DO UPDATE SET last_reset_day = EXCLUDED.last_reset_day, updated_at = now()`,
      [resetDay],
    )
    await pool.query('COMMIT')

    const seconds = ((Date.now() - started) / 1000).toFixed(1)
    console.log(`Seeded in ${seconds}s: ${readings} readings, ${tickets} tickets, ${alerts} alerts, ${users.length} users.`)
  } catch (error) {
    await pool.query('ROLLBACK')
    throw error
  }
}