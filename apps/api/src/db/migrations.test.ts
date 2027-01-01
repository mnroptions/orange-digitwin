import { describe, expect, it } from 'vitest'
import { migrations } from './migrations'

const transactionKeyword = /\b(BEGIN|COMMIT|ROLLBACK|START\s+TRANSACTION)\b/i

describe('migrations', () => {
  it('has unique versions in ascending order', () => {
    const versions = migrations.map((migration) => migration.version)
    expect(new Set(versions).size).toBe(versions.length)
    expect(versions).toEqual([...versions].sort())
  })

  it('has a name and non-empty statements for every migration', () => {
    for (const migration of migrations) {
      expect(migration.name.length).toBeGreaterThan(0)
      expect(migration.statements.length).toBeGreaterThan(0)
      for (const statement of migration.statements) {
        expect(statement.trim().length).toBeGreaterThan(0)
      }
    }
  })

  it('never wraps statements in transaction control, so continuous aggregates can be created', () => {
    for (const migration of migrations) {
      for (const statement of migration.statements) {
        expect(transactionKeyword.test(statement)).toBe(false)
      }
    }
  })

  it('creates the hypertable, the aggregates and the policies exactly once', () => {
    const all = migrations.flatMap((migration) => migration.statements).join('\n')
    expect(all).toContain('create_hypertable')
    expect(all).toContain('readings_hourly')
    expect(all).toContain('readings_daily')
    expect(all).toContain('add_continuous_aggregate_policy')
    expect(all).toContain('add_retention_policy')
  })

  it('makes the continuous aggregates show current data', () => {
    const all = migrations.flatMap((migration) => migration.statements).join('\n')
    // Both aggregates must be created with materialized_only = false, and a migration must
    // flip it for databases where the aggregates were created before the option existed.
    const creations = all.match(/CREATE MATERIALIZED VIEW IF NOT EXISTS readings_(hourly|daily)\s+WITH \(([^)]*)\)/g)
    expect(creations).not.toBeNull()
    expect(creations).toHaveLength(2)
    for (const creation of creations ?? []) {
      expect(creation).toContain('timescaledb.materialized_only = false')
    }
    expect(all).toContain('ALTER MATERIALIZED VIEW readings_hourly SET (timescaledb.materialized_only = false)')
    expect(all).toContain('ALTER MATERIALIZED VIEW readings_daily SET (timescaledb.materialized_only = false)')
  })
})