import type { Migration } from './types'

export const migration001Core: Migration = {
  version: '001',
  name: 'core tables',
  statements: [
    `CREATE TABLE IF NOT EXISTS stations (
      id text PRIMARY KEY,
      name text NOT NULL,
      name_mr text NOT NULL,
      lines text[] NOT NULL,
      x double precision NOT NULL,
      y double precision NOT NULL,
      opened text NOT NULL,
      layout text NOT NULL,
      interchange boolean NOT NULL DEFAULT false
    )`,
    `CREATE TABLE IF NOT EXISTS sites (
      id text PRIMARY KEY,
      name text NOT NULL,
      x double precision NOT NULL,
      y double precision NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      username text NOT NULL UNIQUE,
      password_hash text NOT NULL,
      role text NOT NULL CHECK (role IN ('passenger', 'operator', 'superadmin')),
      demo boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now()
    )`,
    `CREATE TABLE IF NOT EXISTS sessions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      expires_at timestamptz NOT NULL,
      ip text,
      user_agent text
    )`,
    `CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions (user_id)`,
    `CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions (expires_at)`,
    `CREATE TABLE IF NOT EXISTS settings (
      id boolean PRIMARY KEY DEFAULT true CHECK (id),
      passengers_high double precision NOT NULL,
      power_high double precision NOT NULL,
      pm25_high double precision NOT NULL,
      traffic_high double precision NOT NULL,
      tickets_per_train integer NOT NULL DEFAULT 150 CHECK (tickets_per_train BETWEEN 1 AND 1000),
      updated_at timestamptz NOT NULL DEFAULT now()
    )`,
    `CREATE TABLE IF NOT EXISTS alerts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      source_id text NOT NULL,
      metric text NOT NULL,
      value double precision NOT NULL,
      threshold double precision NOT NULL,
      status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged')),
      note text,
      created_at timestamptz NOT NULL DEFAULT now(),
      acknowledged_at timestamptz,
      acknowledged_by uuid REFERENCES users(id)
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS alerts_open_unique ON alerts (source_id, metric) WHERE status = 'open'`,
    `CREATE INDEX IF NOT EXISTS alerts_created_at_idx ON alerts (created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS tickets (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      from_station text NOT NULL,
      to_station text NOT NULL,
      amount integer NOT NULL CHECK (amount > 0),
      status text NOT NULL DEFAULT 'valid' CHECK (status IN ('valid', 'inside', 'used', 'offered', 'refunded')),
      code text NOT NULL UNIQUE,
      bought_at timestamptz NOT NULL DEFAULT now()
    )`,
    `CREATE INDEX IF NOT EXISTS tickets_user_id_idx ON tickets (user_id)`,
    `CREATE INDEX IF NOT EXISTS tickets_bought_at_idx ON tickets (bought_at DESC)`,
    `CREATE TABLE IF NOT EXISTS ticket_legs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      ticket_id uuid NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
      line text NOT NULL,
      train_id text NOT NULL,
      from_station text NOT NULL,
      to_station text NOT NULL,
      departs timestamptz NOT NULL,
      arrives timestamptz NOT NULL,
      km double precision NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS ticket_legs_ticket_id_idx ON ticket_legs (ticket_id)`,
    `CREATE TABLE IF NOT EXISTS wallets (
      user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      balance integer NOT NULL DEFAULT 0 CHECK (balance >= 0)
    )`,
    `CREATE TABLE IF NOT EXISTS wallet_entries (
      id bigserial PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      time timestamptz NOT NULL DEFAULT now(),
      amount integer NOT NULL,
      kind text NOT NULL,
      ticket_id uuid REFERENCES tickets(id) ON DELETE SET NULL
    )`,
    `CREATE INDEX IF NOT EXISTS wallet_entries_user_id_time_idx ON wallet_entries (user_id, time)`,
    `CREATE TABLE IF NOT EXISTS login_attempts (
      id bigserial PRIMARY KEY,
      name text NOT NULL,
      ip text NOT NULL,
      at timestamptz NOT NULL DEFAULT now()
    )`,
    `CREATE INDEX IF NOT EXISTS login_attempts_name_ip_at_idx ON login_attempts (name, ip, at)`,
    `CREATE TABLE IF NOT EXISTS audit_log (
      id bigserial PRIMARY KEY,
      time timestamptz NOT NULL DEFAULT now(),
      username text NOT NULL,
      action text NOT NULL,
      target text
    )`,
    `CREATE INDEX IF NOT EXISTS audit_log_time_idx ON audit_log (time DESC)`,
    `CREATE TABLE IF NOT EXISTS schema_migrations (
      version text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`,
  ],
}