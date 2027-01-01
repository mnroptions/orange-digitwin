import type { Migration } from './types'

/**
 * The day of the last demo reset, kept in the database so a restarted simulator
 * cannot reset the demo data a second time inside the same night: the day lives
 * in memory only, so every restart inside the 03:00 window wiped data bought
 * after the first reset. One row, written in the same transaction as the reset.
 */
export const migration010ResetDay: Migration = {
  version: '010',
  name: 'the day of the last demo reset',
  statements: [
    `CREATE TABLE IF NOT EXISTS demo_reset (
       id boolean PRIMARY KEY DEFAULT true,
       last_reset_day text,
       updated_at timestamptz NOT NULL DEFAULT now(),
       CONSTRAINT demo_reset_single_row CHECK (id)
     )`,
    `INSERT INTO demo_reset (id) VALUES (true) ON CONFLICT (id) DO NOTHING`,
  ],
}