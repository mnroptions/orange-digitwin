import type { Queryable } from './client'

/**
 * Recomputes every train's sold places from the non-refunded ticket legs.
 * Migration 007 runs this to backfill `train_places`; the seed runs it after
 * inserting the demo tickets.
 */
export const REFRESH_TRAIN_PLACES_SQL = `
  INSERT INTO train_places (train_id, sold)
  SELECT tl.train_id, count(*)::int
  FROM ticket_legs tl JOIN tickets t ON t.id = tl.ticket_id
  WHERE t.status <> 'refunded'
  GROUP BY tl.train_id
  ON CONFLICT (train_id) DO UPDATE SET sold = EXCLUDED.sold`

/** Runs the refresh; safe to call at any time. */
export async function refreshTrainPlaces(pool: Queryable): Promise<void> {
  await pool.query(REFRESH_TRAIN_PLACES_SQL)
}