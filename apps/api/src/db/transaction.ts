import type pg from 'pg'
import type { Queryable } from './client'

/**
 * Runs `fn` on a dedicated connection inside a transaction: BEGIN, fn, COMMIT.
 * Any error thrown by `fn` rolls the whole transaction back, and the
 * connection is always released. The returned promise resolves with `fn`'s result.
 */
export async function withTransaction<T>(pool: Queryable, fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await (pool as pg.Pool).connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {
      // The connection may be gone; the original error is what matters.
    }
    throw error
  } finally {
    client.release()
  }
}