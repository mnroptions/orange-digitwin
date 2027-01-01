import { REFRESH_TRAIN_PLACES_SQL } from '../places'
import type { Migration } from './types'

/**
 * The ticketing stage: `train_places` holds one guarded counter per train so a
 * purchase can take a place with a single conditional update
 * (`sold < cap`) instead of counting rows; `tickets.request_id` with its unique
 * index makes a purchase idempotent. The backfill recomputes sold from the
 * existing legs so databases seeded before this migration stay consistent.
 */
export const migration007Ticketing: Migration = {
  version: '007',
  name: 'train_places and tickets.request_id',
  statements: [
    `CREATE TABLE IF NOT EXISTS train_places (
       train_id text PRIMARY KEY,
       sold integer NOT NULL DEFAULT 0 CHECK (sold >= 0)
     )`,
    REFRESH_TRAIN_PLACES_SQL,
    `ALTER TABLE tickets ADD COLUMN IF NOT EXISTS request_id uuid`,
    `CREATE UNIQUE INDEX IF NOT EXISTS tickets_request_id_idx ON tickets (request_id)`,
  ],
}