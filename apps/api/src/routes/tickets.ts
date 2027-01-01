import { randomUUID } from 'node:crypto'
import type { Hono } from 'hono'
import { getStation, idParamSchema, journeysAt, startOfIndiaDay, ticketRequestSchema } from '@twin/shared'
import type { Queryable } from '../db/client'
import { withTransaction } from '../db/transaction'
import { HttpError } from '../http/errors'
import { jsonBody, parseBody, parseQuery } from '../http/validate'
import { isUuid } from '../auth/session'
import { isUniqueViolation, loadLegs, randomTicketCode, TICKET_COLUMNS, ticketJson, type TicketRow } from './ticket-shape'
import type { AppEnv } from '../http/env'
import type { RouteDeps } from './deps'

/** Thrown inside a transaction to abort it; caught outside and turned into an HttpError. */
const SOLD_OUT = Symbol('sold-out')
const NOT_ENOUGH_MONEY = Symbol('not-enough-money')
const DUPLICATE_REQUEST = Symbol('duplicate-request')
const REFUND_IMPOSSIBLE = Symbol('refund-impossible')
const OFFER_TAKEN = Symbol('offer-taken')

/** True when the given train ids are exactly the legs of this journey, in order. */
function sameJourney(trainIds: string[], journey: { legs: { trainId: string }[] }): boolean {
  return journey.legs.length === trainIds.length && journey.legs.every((leg, i) => leg.trainId === trainIds[i])
}

/** The current per-train cap from the settings row. */
async function ticketsPerTrain(pool: Queryable): Promise<number> {
  const res = await pool.query<{ tickets_per_train: number }>(`SELECT tickets_per_train FROM settings WHERE id = true`)
  return res.rows[0]?.tickets_per_train ?? 150
}

/** The wallet balance of one user, or 0 when the row is missing. */
async function walletBalance(pool: Queryable, userId: string): Promise<number> {
  const res = await pool.query<{ balance: number }>(`SELECT balance FROM wallets WHERE user_id = $1`, [userId])
  return res.rows[0]?.balance ?? 0
}

/**
 * Buying, listing, refunding and reselling tickets.
 *
 * Every rule that parallel requests could break is guarded by a conditional
 * UPDATE inside one transaction (see docs/PROGRESS.md): the train places, the
 * ticket status and the wallet balance all change only while the row is still
 * in the expected state, and a failed transition rolls the whole transaction back.
 */
export function registerTicketRoutes(app: Hono<AppEnv>, deps: RouteDeps): void {
  const { pool } = deps

  app.post('/api/tickets', async (c) => {
    const user = c.get('user')
    const body = parseBody(ticketRequestSchema, await jsonBody(c))
    if (getStation(body.from) === undefined || getStation(body.to) === undefined) {
      throw new HttpError(400, 'Unknown station')
    }
    if (body.from === body.to) throw new HttpError(400, 'Stations must be different')

    // Idempotent fast path, scoped to the signed-in user: this requestId already bought a
    // ticket of this user. It runs before the journey check so a re-sent request always
    // answers 200 with the same ticket, even after the train has left (the same request
    // pays only once). Another user's requestId never answers with their ticket.
    const existing = await pool.query<TicketRow>(
      `SELECT ${TICKET_COLUMNS} FROM tickets WHERE request_id = $1 AND user_id = $2`,
      [body.requestId, user.id],
    )
    if (existing.rows[0] !== undefined) {
      const legs = await loadLegs(pool, [existing.rows[0].id])
      return c.json(
        { ticket: ticketJson(existing.rows[0], legs.get(existing.rows[0].id) ?? []), balance: await walletBalance(pool, user.id) },
        200,
      )
    }

    // Any journey of the timetable window (today, tomorrow and the day after) can be
    // bought; a first leg whose departure is already past means the train has left.
    const now = new Date()
    const journeys = journeysAt(body.from, body.to, startOfIndiaDay(now), 1000)
    const journey = journeys.find((j) => sameJourney(body.trainIds, j))
    if (journey === undefined) throw new HttpError(409, 'No such journey')
    if (Date.parse(journey.legs[0].departs) < now.getTime()) throw new HttpError(409, 'Train has departed')
    const amount = journey.amount
    const cap = await ticketsPerTrain(pool)

    for (let attempt = 0; attempt < 3; attempt++) {
      const code = randomTicketCode()
      try {
        const result = await withTransaction(pool, async (client) => {
          // Places first, in ascending train id order, so parallel purchases lock in the same order.
          const sortedTrainIds = [...body.trainIds].sort()
          for (const trainId of sortedTrainIds) {
            await client.query(`INSERT INTO train_places (train_id, sold) VALUES ($1, 0) ON CONFLICT (train_id) DO NOTHING`, [trainId])
            const res = await client.query<{ sold: number }>(
              `UPDATE train_places SET sold = sold + 1 WHERE train_id = $1 AND sold < $2 RETURNING sold`,
              [trainId, cap],
            )
            if ((res.rowCount ?? 0) === 0) throw SOLD_OUT
          }
          const debit = await client.query<{ balance: number }>(
            `UPDATE wallets SET balance = balance - $1 WHERE user_id = $2 AND balance >= $1 RETURNING balance`,
            [amount, user.id],
          )
          if ((debit.rowCount ?? 0) === 0) throw NOT_ENOUGH_MONEY
          const inserted = await client.query<TicketRow>(
            `INSERT INTO tickets (id, user_id, from_station, to_station, amount, status, code, bought_at, request_id)
             VALUES ($1, $2, $3, $4, $5, 'valid', $6, now(), $7)
             ON CONFLICT (request_id) DO NOTHING
             RETURNING ${TICKET_COLUMNS}`,
            [randomUUID(), user.id, body.from, body.to, amount, code, body.requestId],
          )
          if ((inserted.rowCount ?? 0) === 0) throw DUPLICATE_REQUEST
          const ticket = inserted.rows[0]
          for (const leg of journey.legs) {
            await client.query(
              `INSERT INTO ticket_legs (id, ticket_id, line, train_id, from_station, to_station, departs, arrives, km)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
              [randomUUID(), ticket.id, leg.line, leg.trainId, leg.from, leg.to, new Date(leg.departs), new Date(leg.arrives), leg.km],
            )
          }
          await client.query(
            `INSERT INTO wallet_entries (user_id, time, amount, kind, ticket_id) VALUES ($1, now(), $2, 'ticket', $3)`,
            [user.id, -amount, ticket.id],
          )
          return { ticket, balance: debit.rows[0]?.balance ?? 0 }
        })
        return c.json({ ticket: ticketJson(result.ticket, journey.legs), balance: result.balance }, 201)
      } catch (error) {
        if (error === SOLD_OUT) throw new HttpError(409, 'Train is sold out')
        if (error === NOT_ENOUGH_MONEY) throw new HttpError(409, 'Not enough money')
        if (error === DUPLICATE_REQUEST) {
          // Same lookup as above, scoped to this user: the clash is either a concurrent
          // purchase of the same request (answer 200 with its ticket) or another user's
          // requestId (answer 409, never their ticket).
          const again = await pool.query<TicketRow>(
            `SELECT ${TICKET_COLUMNS} FROM tickets WHERE request_id = $1 AND user_id = $2`,
            [body.requestId, user.id],
          )
          if (again.rows[0] === undefined) throw new HttpError(409, 'Request id was used by another purchase')
          const legs = await loadLegs(pool, [again.rows[0].id])
          return c.json(
            { ticket: ticketJson(again.rows[0], legs.get(again.rows[0].id) ?? []), balance: await walletBalance(pool, user.id) },
            200,
          )
        }
        // A random code clash: retry with a fresh code; the transaction rolled back.
        if (isUniqueViolation(error) && attempt < 2) continue
        throw error
      }
    }
    throw new HttpError(409, 'Train is sold out')
  })

  app.get('/api/tickets', async (c) => {
    const user = c.get('user')
    const res = await pool.query<TicketRow>(
      `SELECT ${TICKET_COLUMNS} FROM tickets WHERE user_id = $1 ORDER BY bought_at DESC, id DESC LIMIT 100`,
      [user.id],
    )
    const legsByTicket = await loadLegs(pool, res.rows.map((row) => row.id))
    return c.json({ tickets: res.rows.map((row) => ticketJson(row, legsByTicket.get(row.id) ?? [])) })
  })

  app.post('/api/tickets/:id/refund', async (c) => {
    const user = c.get('user')
    const { id } = parseQuery(idParamSchema, c.req.param())
    if (!isUuid(id)) throw new HttpError(400, 'Invalid ticket id')
    const res = await pool.query<TicketRow & { train_ids: string[] }>(
      `SELECT ${TICKET_COLUMNS},
              ARRAY(SELECT train_id FROM ticket_legs tl WHERE tl.ticket_id = tickets.id ORDER BY tl.train_id) AS train_ids
       FROM tickets WHERE id = $1 AND user_id = $2`,
      [id, user.id],
    )
    const ticket = res.rows[0]
    if (ticket === undefined) throw new HttpError(404, 'Ticket not found')
    if (ticket.status !== 'valid') throw new HttpError(409, 'Refund is not possible')
    const legsRes = await pool.query<{ departs: Date }>(
      `SELECT departs FROM ticket_legs WHERE ticket_id = $1 ORDER BY departs LIMIT 1`,
      [id],
    )
    const firstDepart = legsRes.rows[0]?.departs
    if (firstDepart !== undefined && firstDepart.getTime() <= Date.now()) throw new HttpError(409, 'Refund is not possible')

    try {
      const result = await withTransaction(pool, async (client) => {
        // Free the places first, in ascending train id order; a failed status
        // transition below rolls the whole transaction back.
        for (const trainId of [...ticket.train_ids].sort()) {
          await client.query(`UPDATE train_places SET sold = sold - 1 WHERE train_id = $1 AND sold > 0`, [trainId])
        }
        const refunded = await client.query<TicketRow>(
          `UPDATE tickets SET status = 'refunded' WHERE id = $1 AND user_id = $2 AND status = 'valid' RETURNING ${TICKET_COLUMNS}`,
          [id, user.id],
        )
        if ((refunded.rowCount ?? 0) === 0) throw REFUND_IMPOSSIBLE
        const credit = await client.query<{ balance: number }>(
          `UPDATE wallets SET balance = balance + $1 WHERE user_id = $2 RETURNING balance`,
          [ticket.amount, user.id],
        )
        await client.query(
          `INSERT INTO wallet_entries (user_id, time, amount, kind, ticket_id) VALUES ($1, now(), $2, 'refund', $3)`,
          [user.id, ticket.amount, ticket.id],
        )
        return { ticket: refunded.rows[0], balance: credit.rows[0]?.balance ?? 0 }
      })
      const legs = await loadLegs(pool, [result.ticket.id])
      return c.json({ ticket: ticketJson(result.ticket, legs.get(result.ticket.id) ?? []), balance: result.balance }, 200)
    } catch (error) {
      if (error === REFUND_IMPOSSIBLE) throw new HttpError(409, 'Refund is not possible')
      throw error
    }
  })

  app.post('/api/tickets/:id/offer', async (c) => {
    const user = c.get('user')
    const { id } = parseQuery(idParamSchema, c.req.param())
    if (!isUuid(id)) throw new HttpError(400, 'Invalid ticket id')
    const exists = await pool.query<{ id: string }>(`SELECT id FROM tickets WHERE id = $1 AND user_id = $2`, [id, user.id])
    if (exists.rows[0] === undefined) throw new HttpError(404, 'Ticket not found')
    const res = await pool.query<TicketRow>(
      `UPDATE tickets SET status = 'offered' WHERE id = $1 AND user_id = $2 AND status = 'valid' RETURNING ${TICKET_COLUMNS}`,
      [id, user.id],
    )
    if ((res.rowCount ?? 0) === 0) throw new HttpError(409, 'Only a valid ticket can be offered')
    const legs = await loadLegs(pool, [id])
    return c.json({ ticket: ticketJson(res.rows[0], legs.get(id) ?? []) }, 200)
  })

  app.delete('/api/tickets/:id/offer', async (c) => {
    const user = c.get('user')
    const { id } = parseQuery(idParamSchema, c.req.param())
    if (!isUuid(id)) throw new HttpError(400, 'Invalid ticket id')
    const exists = await pool.query<{ id: string }>(`SELECT id FROM tickets WHERE id = $1 AND user_id = $2`, [id, user.id])
    if (exists.rows[0] === undefined) throw new HttpError(404, 'Ticket not found')
    const res = await pool.query<TicketRow>(
      `UPDATE tickets SET status = 'valid' WHERE id = $1 AND user_id = $2 AND status = 'offered' RETURNING ${TICKET_COLUMNS}`,
      [id, user.id],
    )
    if ((res.rowCount ?? 0) === 0) throw new HttpError(409, 'This ticket is not offered')
    const legs = await loadLegs(pool, [id])
    return c.json({ ticket: ticketJson(res.rows[0], legs.get(id) ?? []) }, 200)
  })

  app.get('/api/offers', async (c) => {
    const user = c.get('user')
    const res = await pool.query<TicketRow>(
      `SELECT ${TICKET_COLUMNS} FROM tickets WHERE status = 'offered' ORDER BY bought_at DESC, id DESC LIMIT 100`,
    )
    const legsByTicket = await loadLegs(pool, res.rows.map((row) => row.id))
    return c.json({
      offers: res.rows.map((row) => ({
        id: row.id,
        from: row.from_station,
        to: row.to_station,
        legs: legsByTicket.get(row.id) ?? [],
        amount: row.amount,
        mine: row.user_id === user.id,
        // Simulated passengers offer anonymously: their tickets can be seen but not bought,
        // because there is no wallet to credit the sale to.
        anonymous: row.user_id === null,
      })),
    })
  })

  app.post('/api/offers/:id/buy', async (c) => {
    const user = c.get('user')
    const { id } = parseQuery(idParamSchema, c.req.param())
    if (!isUuid(id)) throw new HttpError(400, 'Invalid ticket id')
    const res = await pool.query<TicketRow>(`SELECT ${TICKET_COLUMNS} FROM tickets WHERE id = $1 AND user_id IS NOT NULL`, [id])
    const offer = res.rows[0]
    if (offer === undefined) throw new HttpError(404, 'Offer not found')
    const sellerId = offer.user_id as string
    if (sellerId === user.id) throw new HttpError(409, 'This is your own offer')
    if (offer.status !== 'offered') throw new HttpError(409, 'Offer is no longer available')

    for (let attempt = 0; attempt < 3; attempt++) {
      const code = randomTicketCode()
      try {
        const result = await withTransaction(pool, async (client) => {
          const taken = await client.query<TicketRow>(
            `UPDATE tickets SET user_id = $1, status = 'valid', code = $2 WHERE id = $3 AND status = 'offered' RETURNING ${TICKET_COLUMNS}`,
            [user.id, code, id],
          )
          if ((taken.rowCount ?? 0) === 0) throw OFFER_TAKEN
          const newTicket = taken.rows[0]
          // Touch both wallets in ascending user id order, then move the money.
          const [firstId] = [user.id, sellerId].sort()
          const buyerFirst = firstId === user.id
          const debitSql = `UPDATE wallets SET balance = balance - $1 WHERE user_id = $2 AND balance >= $1 RETURNING balance`
          const creditSql = `UPDATE wallets SET balance = balance + $1 WHERE user_id = $2`
          if (buyerFirst) {
            const debit = await client.query<{ balance: number }>(debitSql, [offer.amount, user.id])
            if ((debit.rowCount ?? 0) === 0) throw NOT_ENOUGH_MONEY
            await client.query(creditSql, [offer.amount, sellerId])
          } else {
            await client.query(creditSql, [offer.amount, sellerId])
            const debit = await client.query<{ balance: number }>(debitSql, [offer.amount, user.id])
            if ((debit.rowCount ?? 0) === 0) throw NOT_ENOUGH_MONEY
          }
          await client.query(
            `INSERT INTO wallet_entries (user_id, time, amount, kind, ticket_id) VALUES ($1, now(), $2, 'offer_buy', $3)`,
            [user.id, -offer.amount, id],
          )
          await client.query(
            `INSERT INTO wallet_entries (user_id, time, amount, kind, ticket_id) VALUES ($1, now(), $2, 'offer_sale', $3)`,
            [sellerId, offer.amount, id],
          )
          const balance = await client.query<{ balance: number }>(`SELECT balance FROM wallets WHERE user_id = $1`, [user.id])
          return { ticket: newTicket, balance: balance.rows[0]?.balance ?? 0 }
        })
        const legs = await loadLegs(pool, [result.ticket.id])
        return c.json({ ticket: ticketJson(result.ticket, legs.get(result.ticket.id) ?? []), balance: result.balance }, 200)
      } catch (error) {
        if (error === OFFER_TAKEN) throw new HttpError(409, 'Offer is no longer available')
        if (error === NOT_ENOUGH_MONEY) throw new HttpError(409, 'Not enough money')
        if (isUniqueViolation(error) && attempt < 2) continue
        throw error
      }
    }
    throw new HttpError(409, 'Offer is no longer available')
  })
}