import { randomUUID } from 'node:crypto'
import type { JourneyPlan } from '@twin/shared'
import { dailyPattern, getStations, indiaHourFloat, journeysAt } from '@twin/shared'
import type pg from 'pg'
import type { Queryable } from '../db/client'
import { withTransaction } from '../db/transaction'

/** One leg of a simulated ticket's journey, with times in milliseconds. */
export interface SimLeg {
  trainId: string
  line: 'orange' | 'aqua'
  from: string
  to: string
  km: number
  departsMs: number
  arrivesMs: number
}

/** A ticket the simulator bought for a made-up passenger. */
export interface SimTicket {
  id: string
  code: string
  from: string
  to: string
  amount: number
  legs: SimLeg[]
  entered: boolean
  exited: boolean
  refunded: boolean
  /** True while the ticket sits in the market, offered for resale. */
  offered: boolean
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** A random ticket code, like the seeded ones: T followed by 8 characters. */
export function simTicketCode(rand: () => number): string {
  let code = ''
  for (let i = 0; i < 8; i++) code += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)]
  return `T${code}`
}

/**
 * What should happen with this ticket now: the passenger enters a gate when
 * their first train leaves, and exits when their last train arrives. Pure.
 */
export function ticketAction(ticket: SimTicket, atMs: number): 'enter' | 'exit' | 'none' {
  // A ticket in the market is not being ridden; its buyer gets a fresh tracking object.
  if (ticket.refunded || ticket.offered) return 'none'
  const first = ticket.legs[0]
  const last = ticket.legs[ticket.legs.length - 1]
  if (!ticket.entered) return atMs >= first.departsMs ? 'enter' : 'none'
  if (!ticket.exited) return atMs >= last.arrivesMs ? 'exit' : 'none'
  return 'none'
}

/** A ticket can be refunded while it is valid, not offered and its first train has not left. Pure. */
export function canRefund(ticket: SimTicket, atMs: number): boolean {
  return !ticket.refunded && !ticket.offered && !ticket.entered && atMs < ticket.legs[0].departsMs
}

/** True when every train of the journey still has a free place. Pure. */
export function journeyHasCapacity(
  journey: JourneyPlan,
  soldPerTrain: ReadonlyMap<string, number>,
  ticketsPerTrain: number,
): boolean {
  return journey.legs.every((leg) => (soldPerTrain.get(leg.trainId) ?? 0) < ticketsPerTrain)
}

/**
 * Whether a made-up passenger buys a ticket this tick: the chance follows the
 * daily activity pattern, so most tickets appear around the peaks. Pure.
 */
export function shouldBuyTicket(rand: () => number, at: Date): boolean {
  return rand() < 0.06 * dailyPattern(indiaHourFloat(at))
}

/**
 * Whether an unused ticket is offered for resale this tick. Offered less often
 * than tickets are bought, so the market stays small but alive. Pure.
 */
export function shouldOfferTicket(rand: () => number, at: Date): boolean {
  return rand() < 0.0006 * dailyPattern(indiaHourFloat(at))
}

/**
 * Whether a passenger buys one of the anonymous market offers this tick. Pure.
 */
export function shouldBuyOffer(rand: () => number, at: Date): boolean {
  return rand() < 0.0015 * dailyPattern(indiaHourFloat(at))
}

/**
 * Whether a passenger tries to buy one of the offers put up by a real user this
 * tick: it happens now and then, so an offer the user puts up does not sit
 * unsold forever. Pure.
 */
export function shouldBuyUserOffer(rand: () => number, at: Date): boolean {
  return rand() < 0.01 * dailyPattern(indiaHourFloat(at))
}

/** How many open offers the market holds at the busiest time of the day. */
export const MARKET_OFFER_TARGET = 8

/**
 * How many open offers the market holds at this moment: the daily target scaled
 * by the daily activity pattern, so the market is full during the day and quiet
 * at night, mirroring the passenger flow. Pure.
 */
export function marketOfferTarget(at: Date): number {
  return Math.floor(MARKET_OFFER_TARGET * dailyPattern(indiaHourFloat(at)))
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505'
}

/** Thrown when a train has no free place left; aborts the purchase transaction. */
const SOLD_OUT = Symbol('sold-out')

/** Thrown when a refund flip fails; aborts the transaction so the place decrements roll back. */
const REFUND_UNDOABLE = Symbol('refund-undoable')

function toSimLeg(leg: JourneyPlan['legs'][number]): SimLeg {
  return {
    trainId: leg.trainId,
    line: leg.line,
    from: leg.from,
    to: leg.to,
    km: leg.km,
    departsMs: Date.parse(leg.departs),
    arrivesMs: Date.parse(leg.arrives),
  }
}

/** How many places each of the given trains has sold, from train_places. */
async function soldPlaces(q: Queryable, trainIds: string[]): Promise<Map<string, number>> {
  const res = await q.query<{ train_id: string; sold: number }>(
    `SELECT train_id, sold FROM train_places WHERE train_id = ANY($1)`,
    [trainIds],
  )
  const sales = new Map<string, number>()
  for (const row of res.rows) sales.set(row.train_id, row.sold)
  return sales
}

function pickStationPair(rand: () => number, stationIds: string[]): { from: string; to: string } | null {
  if (stationIds.length < 2) return null
  const fromIdx = Math.min(Math.floor(rand() * stationIds.length), stationIds.length - 1)
  let toIdx = Math.min(Math.floor(rand() * (stationIds.length - 1)), stationIds.length - 2)
  if (toIdx >= fromIdx) toIdx++
  return { from: stationIds[fromIdx], to: stationIds[toIdx] }
}

/**
 * Takes one place on each of the given trains, in ascending train id order so
 * parallel purchases never lock in conflicting orders. Throws SOLD_OUT when any
 * train is already at the cap, which rolls the whole purchase back.
 */
async function takePlaces(client: pg.PoolClient, trainIds: string[], cap: number): Promise<void> {
  for (const trainId of [...trainIds].sort()) {
    await client.query(`INSERT INTO train_places (train_id, sold) VALUES ($1, 0) ON CONFLICT (train_id) DO NOTHING`, [trainId])
    const res = await client.query<{ sold: number }>(
      `UPDATE train_places SET sold = sold + 1 WHERE train_id = $1 AND sold < $2 RETURNING sold`,
      [trainId, cap],
    )
    if ((res.rowCount ?? 0) === 0) throw SOLD_OUT
  }
}

/**
 * Buys one ticket for a made-up passenger: a random station pair, the next
 * journey between them, and one place on every train of the journey, all in a
 * single transaction so no train ever sells more than `ticketsPerTrain` places.
 * Returns null when no attempt fits.
 */
export async function buySimTicket(
  q: Queryable,
  rand: () => number,
  at: Date,
  ticketsPerTrain: number,
): Promise<SimTicket | null> {
  return acquireSimTicket(q, rand, at, ticketsPerTrain, 'valid')
}

/**
 * Puts one fresh offer on the market: a ticket from a made-up passenger, inserted
 * directly as an open offer with a journey and a price of its own. `avoidPairs`
 * keeps the market diverse: pairs already open are skipped. Returns null when no
 * attempt fits.
 */
export async function createSimOffer(
  q: Queryable,
  rand: () => number,
  at: Date,
  ticketsPerTrain: number,
  avoidPairs?: ReadonlySet<string>,
): Promise<SimTicket | null> {
  const offer = await acquireSimTicket(q, rand, at, ticketsPerTrain, 'offered', avoidPairs)
  if (offer !== null) offer.offered = true
  return offer
}

/**
 * The shared purchase behind both entry points: a random station pair, the next
 * journey between them and one place on every train, inserted with the given
 * status. Three attempts, skipping pairs in `avoidPairs`; returns null when no
 * attempt fits.
 */
async function acquireSimTicket(
  q: Queryable,
  rand: () => number,
  at: Date,
  ticketsPerTrain: number,
  status: 'valid' | 'offered',
  avoidPairs?: ReadonlySet<string>,
): Promise<SimTicket | null> {
  const stationIds = getStations().map((station) => station.id)
  for (let attempt = 0; attempt < 3; attempt++) {
    const pair = pickStationPair(rand, stationIds)
    if (!pair) return null
    if (avoidPairs !== undefined && avoidPairs.has(`${pair.from}->${pair.to}`)) continue
    const journey = journeysAt(pair.from, pair.to, at, 1)[0]
    if (!journey) continue
    const sales = await soldPlaces(q, journey.legs.map((leg) => leg.trainId))
    if (!journeyHasCapacity(journey, sales, ticketsPerTrain)) continue
    const ticket: SimTicket = {
      id: randomUUID(),
      code: simTicketCode(rand),
      from: pair.from,
      to: pair.to,
      amount: journey.amount,
      legs: journey.legs.map(toSimLeg),
      entered: false,
      exited: false,
      refunded: false,
      offered: status === 'offered',
    }
    try {
      await withTransaction(q, async (client) => {
        await takePlaces(client, ticket.legs.map((leg) => leg.trainId), ticketsPerTrain)
        await insertTicketRows(client, ticket, rand, status)
      })
      return ticket
    } catch (error) {
      // Sold out or a code clash: retry with a fresh pair and code.
      if (error === SOLD_OUT || (isUniqueViolation(error) && attempt < 2)) continue
      throw error
    }
  }
  return null
}

/** Inserts the ticket and its legs; retries with a fresh code on a code clash. */
async function insertTicketRows(
  client: pg.PoolClient,
  ticket: SimTicket,
  rand: () => number,
  status: 'valid' | 'offered',
): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      // A failed insert aborts the whole transaction, so the retry rolls back to this
      // savepoint instead: the train places taken above survive the code clash.
      await client.query('SAVEPOINT ticket_insert')
      await client.query(
        `INSERT INTO tickets (id, user_id, from_station, to_station, amount, status, code, bought_at)
         VALUES ($1, NULL, $2, $3, $4, $5, $6, $7)`,
        [ticket.id, ticket.from, ticket.to, ticket.amount, status, ticket.code, new Date()],
      )
      for (const leg of ticket.legs) {
        await client.query(
          `INSERT INTO ticket_legs (id, ticket_id, line, train_id, from_station, to_station, departs, arrives, km)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [randomUUID(), ticket.id, leg.line, leg.trainId, leg.from, leg.to, new Date(leg.departsMs), new Date(leg.arrivesMs), leg.km],
        )
      }
      await client.query('RELEASE SAVEPOINT ticket_insert')
      return
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT ticket_insert')
      if (isUniqueViolation(error) && attempt < 2) {
        ticket.code = simTicketCode(rand)
        continue
      }
      throw error
    }
  }
}

/**
 * Applies one ticket action in the database with a conditional update, so the
 * state machine can never skip or repeat a transition. Returns false when the
 * ticket is not in the expected state; the transaction rolls back any place
 * changes the action had already made.
 */
export async function applyTicketAction(
  q: Queryable,
  ticket: SimTicket,
  action: 'enter' | 'exit' | 'refund',
): Promise<boolean> {
  try {
    return await withTransaction(q, async (client) => {
      if (action === 'enter') {
        const res = await client.query<{ id: string }>(
          `UPDATE tickets SET status = 'inside' WHERE id = $1 AND status = 'valid' RETURNING id`,
          [ticket.id],
        )
        if ((res.rowCount ?? 0) === 0) return false
        await insertGateEvent(client, ticket, 'enter', 'entered', ticket.legs[0].from, new Date(ticket.legs[0].departsMs))
        ticket.entered = true
        return true
      }
      if (action === 'exit') {
        const res = await client.query<{ id: string }>(
          `UPDATE tickets SET status = 'used' WHERE id = $1 AND status = 'inside' RETURNING id`,
          [ticket.id],
        )
        if ((res.rowCount ?? 0) === 0) return false
        const last = ticket.legs[ticket.legs.length - 1]
        await insertGateEvent(client, ticket, 'exit', 'exited', last.to, new Date(last.arrivesMs))
        ticket.exited = true
        return true
      }
      // Refund: free the places first, in ascending train id order, then flip
      // the status; a failed flip throws so the decrements roll back.
      for (const trainId of [...new Set(ticket.legs.map((leg) => leg.trainId))].sort()) {
        await client.query(`UPDATE train_places SET sold = sold - 1 WHERE train_id = $1 AND sold > 0`, [trainId])
      }
      const res = await client.query<{ id: string }>(
        `UPDATE tickets SET status = 'refunded' WHERE id = $1 AND status = 'valid' RETURNING id`,
        [ticket.id],
      )
      if ((res.rowCount ?? 0) === 0) throw REFUND_UNDOABLE
      ticket.refunded = true
      return true
    })
  } catch (error) {
    if (error === REFUND_UNDOABLE) return false
    throw error
  }
}

async function insertGateEvent(
  q: Queryable,
  ticket: SimTicket,
  direction: 'enter' | 'exit',
  result: 'entered' | 'exited',
  stationId: string,
  time: Date,
): Promise<void> {
  await q.query(
    `INSERT INTO gate_events (id, time, ticket_id, user_id, station_id, direction, result, reason)
     VALUES ($1, $2, $3, NULL, $4, $5, $6, NULL)`,
    [randomUUID(), time, ticket.id, stationId, direction, result],
  )
}

/** One raw leg row of an offer bought from the market. */
interface MarketLegRow {
  train_id: string
  line: string
  from_station: string
  to_station: string
  departs: Date
  arrives: Date
  km: number
}

/**
 * Offers a simulated ticket for resale: only a valid ticket that has not been
 * entered yet can be offered. Returns false when the row is gone or changed
 * between the read and the conditional update, so the caller forgets it.
 */
export async function offerSimTicket(q: Queryable, ticket: SimTicket): Promise<boolean> {
  const res = await q.query<{ id: string }>(
    `UPDATE tickets SET status = 'offered' WHERE id = $1 AND status = 'valid' RETURNING id`,
    [ticket.id],
  )
  if ((res.rowCount ?? 0) === 0) return false
  ticket.offered = true
  return true
}

/**
 * A simulated passenger buys one of the anonymous market offers whose first
 * train has not left yet: the same legs and price move to a fresh ticket with
 * a new code. No train place changes, because the seat is transferred, and the
 * returned ticket takes over the gate tracking from here on.
 */
export async function buySimOffer(q: Queryable, rand: () => number): Promise<SimTicket | null> {
  const res = await q.query<{ id: string; from_station: string; to_station: string; amount: number }>(
    `SELECT t.id, t.from_station, t.to_station, t.amount
     FROM tickets t
     WHERE t.status = 'offered' AND t.user_id IS NULL
       AND (SELECT min(tl.departs) FROM ticket_legs tl WHERE tl.ticket_id = t.id) > now()
     ORDER BY random()
     LIMIT 1`,
  )
  const row = res.rows[0]
  if (row === undefined) return null
  const code = simTicketCode(rand)
  const taken = await q.query<{ id: string }>(
    `UPDATE tickets SET status = 'valid', code = $2 WHERE id = $1 AND status = 'offered' RETURNING id`,
    [row.id, code],
  )
  if ((taken.rowCount ?? 0) === 0) return null
  const legsRes = await q.query<MarketLegRow>(
    `SELECT train_id, line, from_station, to_station, departs, arrives, km
     FROM ticket_legs WHERE ticket_id = $1 ORDER BY departs`,
    [row.id],
  )
  return {
    id: row.id,
    code,
    from: row.from_station,
    to: row.to_station,
    amount: row.amount,
    legs: legsRes.rows.map((leg) => ({
      trainId: leg.train_id,
      line: leg.line as SimLeg['line'],
      from: leg.from_station,
      to: leg.to_station,
      km: leg.km,
      departsMs: leg.departs.getTime(),
      arrivesMs: leg.arrives.getTime(),
    })),
    entered: false,
    exited: false,
    refunded: false,
    offered: false,
  }
}

/**
 * Keeps the market alive: removes the anonymous offers whose first train has
 * already left and, while fewer buyable offers are open than the daily target,
 * puts fresh offers from made-up passengers on the market — each with a journey
 * and a price of its own, and no two open offers sharing a station pair. Returns
 * the offers newly put on the market.
 */
export async function keepMarketAlive(
  q: Queryable,
  rand: () => number,
  at: Date,
  ticketsPerTrain: number,
): Promise<SimTicket[]> {
  await q.query(
    `DELETE FROM tickets t
     WHERE t.status = 'offered' AND t.user_id IS NULL
       AND EXISTS (SELECT 1 FROM ticket_legs tl WHERE tl.ticket_id = t.id AND tl.departs <= $1)`,
    [at],
  )
  const openRes = await q.query<{ id: string; from_station: string; to_station: string }>(
    `SELECT t.id, t.from_station, t.to_station
     FROM tickets t
     WHERE t.status = 'offered' AND t.user_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM ticket_legs tl WHERE tl.ticket_id = t.id AND tl.departs <= $1)`,
    [at],
  )
  const avoidPairs = new Set(openRes.rows.map((row) => `${row.from_station}->${row.to_station}`))
  const created: SimTicket[] = []
  while (openRes.rows.length + created.length < marketOfferTarget(at)) {
    const offer = await createSimOffer(q, rand, at, ticketsPerTrain, avoidPairs)
    if (offer === null) break
    created.push(offer)
    avoidPairs.add(`${offer.from}->${offer.to}`)
  }
  return created
}

/**
 * A made-up passenger buys one of the open offers of a real user: the ticket
 * becomes anonymous with a fresh code, and the seller's wallet is credited with
 * an offer_sale entry, so the balance still equals the sum of the entries.
 * Returns null when no offer is open or it changed between the read and the
 * purchase.
 */
export async function buyUserOffer(q: Queryable, rand: () => number): Promise<SimTicket | null> {
  const res = await q.query<{ id: string; user_id: string; from_station: string; to_station: string; amount: number }>(
    `SELECT t.id, t.user_id, t.from_station, t.to_station, t.amount
     FROM tickets t
     WHERE t.status = 'offered' AND t.user_id IS NOT NULL
       AND (SELECT min(tl.departs) FROM ticket_legs tl WHERE tl.ticket_id = t.id) > now()
     ORDER BY random()
     LIMIT 1`,
  )
  const row = res.rows[0]
  if (row === undefined) return null
  const code = simTicketCode(rand)
  const bought = await withTransaction(q, async (client) => {
    const taken = await client.query<{ id: string }>(
      `UPDATE tickets SET user_id = NULL, status = 'valid', code = $2 WHERE id = $1 AND status = 'offered' AND user_id = $3 RETURNING id`,
      [row.id, code, row.user_id],
    )
    if ((taken.rowCount ?? 0) === 0) return false
    // The buyer is a made-up passenger without a wallet, so only the seller's
    // side of the sale is recorded: the credit and the entry, in that order.
    await client.query(`UPDATE wallets SET balance = balance + $1 WHERE user_id = $2`, [row.amount, row.user_id])
    await client.query(
      `INSERT INTO wallet_entries (user_id, time, amount, kind, ticket_id) VALUES ($1, now(), $2, 'offer_sale', $3)`,
      [row.user_id, row.amount, row.id],
    )
    return true
  })
  if (!bought) return null
  const legsRes = await q.query<MarketLegRow>(
    `SELECT train_id, line, from_station, to_station, departs, arrives, km
     FROM ticket_legs WHERE ticket_id = $1 ORDER BY departs`,
    [row.id],
  )
  return {
    id: row.id,
    code,
    from: row.from_station,
    to: row.to_station,
    amount: row.amount,
    legs: legsRes.rows.map((leg) => ({
      trainId: leg.train_id,
      line: leg.line as SimLeg['line'],
      from: leg.from_station,
      to: leg.to_station,
      km: leg.km,
      departsMs: leg.departs.getTime(),
      arrivesMs: leg.arrives.getTime(),
    })),
    entered: false,
    exited: false,
    refunded: false,
    offered: false,
  }
}