import type { Migration } from './types'

/**
 * Migration 003 registered the hourly refresh policy with start_offset => 3 hours.
 * Once that policy fired, any data older than ~3h10m became invisible to
 * /api/readings?bucket=hour: the continuous aggregate neither materializes it
 * nor serves it in real time. The endpoint allows windows up to 168 hours
 * (hoursQuerySchema), so the policy has to cover at least that much. 8 days
 * gives 168h + the 10-minute end_offset some slack.
 */
export const migration008CaggWindow: Migration = {
  version: '008',
  name: 'hourly aggregate covers the largest query window',
  statements: [
    `SELECT remove_continuous_aggregate_policy('readings_hourly', if_exists => TRUE)`,
    `SELECT add_continuous_aggregate_policy('readings_hourly', start_offset => INTERVAL '8 days', end_offset => INTERVAL '10 minutes', schedule_interval => INTERVAL '10 minutes', if_not_exists => TRUE)`,
  ],
}