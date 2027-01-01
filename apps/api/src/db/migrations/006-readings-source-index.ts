import type { Migration } from './types'

/**
 * The readings endpoint answers per series (source + metric + time range).
 * The existing index leads with time; this one leads with the series so a
 * single-series query never touches the other 97 series in the window.
 */
export const migration006ReadingsSourceIndex: Migration = {
  version: '006',
  name: 'index on readings (source_id, metric, time)',
  statements: [
    `CREATE INDEX IF NOT EXISTS readings_source_metric_time_idx ON readings (source_id, metric, time DESC)`,
  ],
}