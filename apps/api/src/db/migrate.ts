import { pathToFileURL } from 'node:url'
import type { Queryable } from './client'
import { closePool, getPool } from './client'
import { migrations } from './migrations'

/**
 * Applies every migration that has not been applied yet. Statements run one by
 * time, outside of a transaction: a continuous aggregate cannot be created
 * inside a transaction block. Every statement is idempotent, so a failed run
 * can simply be repeated.
 */
export async function runMigrations(pool: Queryable): Promise<void> {
  await pool.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`,
  )
  const applied = await pool.query<{ version: string }>('SELECT version FROM schema_migrations')
  const appliedVersions = new Set(applied.rows.map((row) => row.version))
  for (const migration of migrations) {
    if (appliedVersions.has(migration.version)) continue
    console.log(`Applying ${migration.version}: ${migration.name}`)
    for (const statement of migration.statements) {
      await pool.query(statement)
    }
    await pool.query('INSERT INTO schema_migrations (version) VALUES ($1)', [migration.version])
    appliedVersions.add(migration.version)
    console.log(`Applied ${migration.version}`)
  }
  console.log('All migrations applied')
}

// Runs the migration directly when this module is the entry point of the process.
const entry = process.argv[1]
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  runMigrations(getPool())
    .catch((error: unknown) => {
      console.error('Migration failed:', error instanceof Error ? error.message : String(error))
      process.exitCode = 1
    })
    .finally(() => {
      closePool().catch(() => {})
    })
}