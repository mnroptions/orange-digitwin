import type { Migration } from './types'

/**
 * Migration 003 created the continuous aggregates without the
 * `timescaledb.materialized_only` option, and this TimescaleDB build defaults it to true —
 * so queries against the aggregates never included the current, not-yet-materialised data.
 * This migration flips both aggregates to `materialized_only = false` on databases where 003
 * already ran. Setting a reloption is idempotent, so re-running is harmless.
 */
export const migration004CaggCurrentData: Migration = {
  version: '004',
  name: 'continuous aggregates show current data',
  statements: [
    `ALTER MATERIALIZED VIEW readings_hourly SET (timescaledb.materialized_only = false)`,
    `ALTER MATERIALIZED VIEW readings_daily SET (timescaledb.materialized_only = false)`,
  ],
}