import type { Migration } from './types'

export const migration002Hypertables: Migration = {
  version: '002',
  name: 'hypertables for readings and gate_events',
  statements: [
    `CREATE TABLE IF NOT EXISTS readings (
      time timestamptz NOT NULL,
      source_id text NOT NULL,
      metric text NOT NULL,
      value double precision NOT NULL
    )`,
    `SELECT create_hypertable('readings', 'time', chunk_time_interval => INTERVAL '1 day', if_not_exists => TRUE)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS readings_time_source_metric_idx ON readings (time, source_id, metric)`,
    `CREATE TABLE IF NOT EXISTS gate_events (
      id uuid NOT NULL,
      time timestamptz NOT NULL,
      ticket_id uuid NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
      user_id uuid,
      station_id text NOT NULL,
      direction text NOT NULL CHECK (direction IN ('enter', 'exit')),
      result text NOT NULL CHECK (result IN ('entered', 'exited', 'refused')),
      reason text,
      PRIMARY KEY (time, id)
    )`,
    `SELECT create_hypertable('gate_events', 'time', chunk_time_interval => INTERVAL '1 day', if_not_exists => TRUE)`,
    `CREATE INDEX IF NOT EXISTS gate_events_ticket_id_idx ON gate_events (ticket_id)`,
    `CREATE INDEX IF NOT EXISTS gate_events_station_time_idx ON gate_events (station_id, time DESC)`,
    `CREATE TABLE IF NOT EXISTS latest_readings (
      source_id text NOT NULL,
      metric text NOT NULL,
      value double precision NOT NULL,
      time timestamptz NOT NULL,
      PRIMARY KEY (source_id, metric)
    )`,
  ],
}