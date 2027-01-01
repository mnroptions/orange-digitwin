import type { Queryable } from '../db/client'

/**
 * Inserts rows with chunked multi-row INSERT statements, so large seed data
 * goes in quickly. Column names are internal constants, never user input.
 * With `conflictNothing`, rows that already exist are skipped instead of
 * failing, so a reset cannot clash with a simulator tick.
 */
export async function insertRows(
  pool: Queryable,
  table: string,
  columns: string[],
  rows: unknown[][],
  chunkSize = 5000,
  conflictNothing = false,
): Promise<void> {
  for (let start = 0; start < rows.length; start += chunkSize) {
    const chunk = rows.slice(start, start + chunkSize)
    const values: string[] = []
    const params: unknown[] = []
    for (const row of chunk) {
      const placeholders: string[] = []
      for (const value of row) {
        params.push(value)
        placeholders.push(`$${params.length}`)
      }
      values.push(`(${placeholders.join(', ')})`)
    }
    const suffix = conflictNothing ? ' ON CONFLICT DO NOTHING' : ''
    await pool.query(`INSERT INTO ${table} (${columns.join(', ')}) VALUES ${values.join(', ')}${suffix}`, params)
  }
}