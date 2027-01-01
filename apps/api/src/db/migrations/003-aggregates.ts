import type { Migration } from './types'

export const migration003Aggregates: Migration = {
  version: '003',
  name: 'continuous aggregates, retention and compression',
  statements: [
    `CREATE MATERIALIZED VIEW IF NOT EXISTS readings_hourly
     WITH (timescaledb.continuous, timescaledb.materialized_only = false) AS
     SELECT time_bucket('1 hour', time) AS bucket, source_id, metric,
            avg(value) AS avg_value, min(value) AS min_value, max(value) AS max_value
     FROM readings
     GROUP BY bucket, source_id, metric
     WITH NO DATA`,
    `SELECT add_continuous_aggregate_policy('readings_hourly', start_offset => INTERVAL '3 hours', end_offset => INTERVAL '10 minutes', schedule_interval => INTERVAL '10 minutes', if_not_exists => TRUE)`,
    `CREATE MATERIALIZED VIEW IF NOT EXISTS readings_daily
     WITH (timescaledb.continuous, timescaledb.materialized_only = false) AS
     SELECT time_bucket('1 day', time) AS bucket, source_id, metric,
            avg(value) AS avg_value, min(value) AS min_value, max(value) AS max_value
     FROM readings
     GROUP BY bucket, source_id, metric
     WITH NO DATA`,
    `SELECT add_continuous_aggregate_policy('readings_daily', start_offset => INTERVAL '7 days', end_offset => INTERVAL '30 minutes', schedule_interval => INTERVAL '1 hour', if_not_exists => TRUE)`,
    `SELECT add_retention_policy('readings', drop_after => INTERVAL '30 days', if_not_exists => TRUE)`,
    `ALTER TABLE readings SET (timescaledb.compress, timescaledb.compress_segmentby = 'source_id, metric', timescaledb.compress_orderby = 'time DESC')`,
    `SELECT add_compression_policy('readings', compress_after => INTERVAL '7 days', if_not_exists => TRUE)`,
  ],
}