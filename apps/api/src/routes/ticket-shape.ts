import type { JourneyLeg, LineId } from '@twin/shared'
import { toIndiaIso } from '@twin/shared'
import type { Queryable } from '../db/client'

/** Columns of a full ticket row, in the order every ticket query selects them. */
export const TICKET_COLUMNS = 'id, user_id, from_station, to_station, amount, status, code, bought_at'

/** Columns of one row of the ticket_legs table. */
export const LEG_COLUMNS = 'ticket_id, line, train_id, from_station, to_station, departs, arrives, km'

/** One raw ticket row as it comes from the database. */
export interface TicketRow {
  id: string
  user_id: string | null
  from_station: string
  to_station: string
  amount: number
  status: string
  code: string
  bought_at: Date
}

/** One raw leg row as it comes from the database. */
interface LegRow {
  ticket_id: string
  line: string
  train_id: string
  from_station: string
  to_station: string
  departs: Date
  arrives: Date
  km: number
}

/** Loads the legs of the given tickets, grouped by ticket id, in departure order. */
export async function loadLegs(pool: Queryable, ticketIds: string[]): Promise<Map<string, JourneyLeg[]>> {
  const byTicket = new Map<string, JourneyLeg[]>()
  if (ticketIds.length === 0) return byTicket
  const res = await pool.query<LegRow>(
    `SELECT ${LEG_COLUMNS} FROM ticket_legs WHERE ticket_id = ANY($1) ORDER BY ticket_id, departs`,
    [ticketIds],
  )
  for (const row of res.rows) {
    let legs = byTicket.get(row.ticket_id)
    if (legs === undefined) {
      legs = []
      byTicket.set(row.ticket_id, legs)
    }
    legs.push({
      trainId: row.train_id,
      line: row.line as LineId,
      from: row.from_station,
      to: row.to_station,
      departs: toIndiaIso(row.departs),
      arrives: toIndiaIso(row.arrives),
      km: row.km,
    })
  }
  return byTicket
}

/** One ticket as JSON: the shared shape, with its legs attached. */
export function ticketJson(row: TicketRow, legs: JourneyLeg[]): Record<string, unknown> {
  return {
    id: row.id,
    from: row.from_station,
    to: row.to_station,
    legs,
    amount: row.amount,
    status: row.status,
    code: row.code,
    boughtAt: toIndiaIso(row.bought_at),
  }
}

/** True for a PostgreSQL unique-violation error. */
export function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505'
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** A random ticket code, like the seeded ones: T followed by 8 characters. */
export function randomTicketCode(): string {
  let code = ''
  for (let i = 0; i < 8; i++) code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]
  return `T${code}`
}