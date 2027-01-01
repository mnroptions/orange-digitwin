import pg from 'pg'
import { config } from '../config'
import { runMigrations } from '../db/migrate'
import { seedReference } from '../seed/reference'
import { seedUsers } from '../seed/users'

export interface TestDatabase {
  /** The pool of the fresh test database. */
  pool: pg.Pool
  /** Connection string pointing at the fresh test database. */
  connectionString: string
}

const DB_NAME_PREFIX = 'twin_test_'

/** Admin connection string: the same server, the maintenance database. */
function adminUrl(): string {
  return config.databaseUrl.replace(/\/[^/]*$/, '/postgres')
}

function dbName(tag: string): string {
  if (!/^[a-z][a-z0-9_]*$/.test(tag)) throw new Error(`Invalid test database tag: ${tag}`)
  return `${DB_NAME_PREFIX}${tag}`
}

/**
 * Creates a fresh database for one test file: drop and recreate it, install
 * the TimescaleDB extension, run the migrations and insert the demo accounts.
 */
export async function createTestDatabase(tag: string, poolSize = 5): Promise<TestDatabase> {
  const name = dbName(tag)
  const admin = new pg.Client({ connectionString: adminUrl() })
  await admin.connect()
  await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`)
  await admin.query(`CREATE DATABASE ${name} TEMPLATE template0`)
  await admin.end()

  const connectionString = config.databaseUrl.replace(/\/[^/]*$/, `/${name}`)
  const pool = new pg.Pool({ connectionString, max: poolSize })
  await pool.query(`CREATE EXTENSION IF NOT EXISTS timescaledb`)
  await runMigrations(pool)
  await seedReference(pool)
  await seedUsers(pool)
  return { pool, connectionString }
}

/** Ends the pool and drops the test database. */
export async function dropTestDatabase(db: TestDatabase, tag: string): Promise<void> {
  await db.pool.end()
  const name = dbName(tag)
  const admin = new pg.Client({ connectionString: adminUrl() })
  await admin.connect()
  await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`)
  await admin.end()
}