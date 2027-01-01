import type { Migration } from './types'

/**
 * The simulator checks how many non-refunded tickets a train has sold before
 * offering a place on it, joining ticket_legs on train_id. Without this index
 * that count scans every leg; with it the check stays fast as the data grows.
 */
export const migration005TicketLegsIndex: Migration = {
  version: '005',
  name: 'index on ticket_legs.train_id',
  statements: [
    `CREATE INDEX IF NOT EXISTS ticket_legs_train_id_idx ON ticket_legs (train_id)`,
  ],
}