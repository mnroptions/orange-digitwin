import pg from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { config } from '../config'
import * as schema from './schema'

export type Queryable = pg.Pool | pg.PoolClient

let pool: pg.Pool | null = null

/** A lazily created connection pool; creating it does not connect. */
export function getPool(): pg.Pool {
  if (!pool) {
    pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 })
    // Without a handler, an idle client that drops (for example when the
    // database restarts) would crash the process. Logging here lets every
    // caller reconnect on its next query instead.
    pool.on('error', (error: Error) => {
      console.error(`Database connection error: ${error.message}`)
    })
  }
  return pool
}

/** The Drizzle database over the pool. */
export function getDb() {
  return drizzle(getPool(), { schema })
}

/** True when the database answers a trivial query. */
export async function databaseHealthy(): Promise<boolean> {
  try {
    await getPool().query('SELECT 1')
    return true
  } catch {
    return false
  }
}

/** Ends the pool (for clean shutdown in scripts). */
export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end()
    pool = null
  }
}