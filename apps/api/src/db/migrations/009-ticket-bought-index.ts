import type { Migration } from './types'

/**
 * The dashboard's "today's ticket sales" figure counts tickets bought since
 * the start of the India day. Without this index that count scans every
 * ticket row; with it the sum stays fast as the data grows.
 */
export const migration009TicketBoughtIndex: Migration = {
  version: '009',
  name: 'index on tickets.bought_at',
  statements: [
    `CREATE INDEX IF NOT EXISTS tickets_bought_at_idx ON tickets (bought_at)`,
  ],
}