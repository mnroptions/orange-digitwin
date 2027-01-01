import { randomUUID } from 'node:crypto'
import type { Hono } from 'hono'
import { gateRequestSchema } from '@twin/shared'
import type { Queryable } from '../db/client'
import { withTransaction } from '../db/transaction'
import { HttpError } from '../http/errors'
import { jsonBody, parseBody } from '../http/validate'
import { loadLegs, ticketJson, TICKET_COLUMNS, type TicketRow } from './ticket-shape'
import type { AppEnv } from '../http/env'
import type { RouteDeps } from './deps'

/** The reason a ticket in this status cannot pass this kind of gate. */
function refusalReason(status: string, direction: 'enter' | 'exit'): string {
  if (status === 'inside') return 'Ticket already entered'
  if (status === 'used') return 'Ticket already used'
  if (status === 'offered') return 'Ticket is offered for resale'
  if (status === 'refunded') return 'Ticket was refunded'
  if (direction === 'exit' && status === 'valid') return 'Ticket not entered yet'
  return 'Ticket cannot pass this gate'
}

async function insertGateEvent(
  q: Queryable,
  ticketId: string,
  userId: string,
  stationId: string,
  direction: 'enter' | 'exit',
  result: 'entered' | 'exited' | 'refused',
  reason: string | null,
): Promise<void> {
  await q.query(
    `INSERT INTO gate_events (id, time, ticket_id, user_id, station_id, direction, result, reason)
     VALUES ($1, now(), $2, $3, $4, $5, $6, $7)`,
    [randomUUID(), ticketId, userId, stationId, direction, result, reason],
  )
}

/**
 * The gate: every passage, allowed or refused, is recorded in gate_events.
 * The status transition is a conditional update inside one transaction, so a
 * ticket can never enter or exit twice, and the refusal is committed with the
 * status read that produced it.
 */
export function registerGateRoutes(app: Hono<AppEnv>, deps: RouteDeps): void {
  const { pool } = deps

  app.post('/api/gates', async (c) => {
    const user = c.get('user')
    const body = parseBody(gateRequestSchema, await jsonBody(c))
    // Passengers only with their own tickets (404 otherwise); operator and superadmin gate every ticket.
    const everyTicket = user.role !== 'passenger'
    const res = everyTicket
      ? await pool.query<TicketRow>(`SELECT ${TICKET_COLUMNS} FROM tickets WHERE code = $1`, [body.code])
      : await pool.query<TicketRow>(
          `SELECT ${TICKET_COLUMNS} FROM tickets WHERE code = $1 AND user_id = $2`,
          [body.code, user.id],
        )
    const ticket = res.rows[0]
    if (ticket === undefined) throw new HttpError(404, 'Ticket not found')

    const legsRes = await pool.query<{ from_station: string; to_station: string }>(
      `SELECT from_station, to_station FROM ticket_legs WHERE ticket_id = $1 ORDER BY departs`,
      [ticket.id],
    )
    const legs = legsRes.rows
    const boundary = body.direction === 'enter' ? legs[0]?.from_station : legs[legs.length - 1]?.to_station
    if (boundary === undefined || body.stationId !== boundary) {
      const reason = body.direction === 'enter' ? 'Wrong station for entering' : 'Wrong station for exiting'
      await insertGateEvent(pool, ticket.id, user.id, body.stationId, body.direction, 'refused', reason)
      throw new HttpError(409, reason)
    }

    const refusal = await withTransaction(pool, async (client) => {
      const next = body.direction === 'enter' ? 'inside' : 'used'
      const expected = body.direction === 'enter' ? 'valid' : 'inside'
      // The status condition keeps the transition atomic; the owner condition only binds passengers.
      const updated = everyTicket
        ? await client.query<{ status: string }>(
            `UPDATE tickets SET status = $1 WHERE id = $2 AND status = $3 RETURNING status`,
            [next, ticket.id, expected],
          )
        : await client.query<{ status: string }>(
            `UPDATE tickets SET status = $1 WHERE id = $2 AND user_id = $3 AND status = $4 RETURNING status`,
            [next, ticket.id, user.id, expected],
          )
      if ((updated.rowCount ?? 0) === 0) {
        const current = await client.query<{ status: string }>(`SELECT status FROM tickets WHERE id = $1`, [ticket.id])
        const reason = refusalReason(current.rows[0]?.status ?? 'unknown', body.direction)
        await insertGateEvent(client, ticket.id, user.id, body.stationId, body.direction, 'refused', reason)
        return reason
      }
      await insertGateEvent(client, ticket.id, user.id, body.stationId, body.direction, body.direction === 'enter' ? 'entered' : 'exited', null)
      return null
    })
    if (refusal !== null) throw new HttpError(409, refusal)

    const fresh = await pool.query<TicketRow>(`SELECT ${TICKET_COLUMNS} FROM tickets WHERE id = $1`, [ticket.id])
    const legsByTicket = await loadLegs(pool, [ticket.id])
    return c.json({ ticket: ticketJson(fresh.rows[0], legsByTicket.get(ticket.id) ?? []) }, 200)
  })
}