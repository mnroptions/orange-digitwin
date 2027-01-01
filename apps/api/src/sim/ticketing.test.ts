import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { JourneyPlan } from '@twin/shared'
import { mulberry32 } from '../seed/prng'
import {
  buySimOffer,
  buySimTicket,
  buyUserOffer,
  canRefund,
  journeyHasCapacity,
  keepMarketAlive,
  marketOfferTarget,
  offerSimTicket,
  shouldBuyOffer,
  shouldBuyTicket,
  shouldBuyUserOffer,
  shouldOfferTicket,
  simTicketCode,
  ticketAction,
  type SimTicket,
} from './ticketing'
import { createTestDatabase, dropTestDatabase, type TestDatabase } from '../test/db'

const DEPARTS_MS = 10_000
const ARRIVES_MS = 50_000

function makeTicket(overrides: Partial<SimTicket> = {}): SimTicket {
  return {
    id: 'ticket-1',
    code: 'TABCDEFG',
    from: 'khapri',
    to: 'automotive-square',
    amount: 60,
    legs: [
      {
        trainId: 'orange-up-20260615-0900',
        line: 'orange',
        from: 'khapri',
        to: 'midstation',
        km: 8,
        departsMs: DEPARTS_MS,
        arrivesMs: 30_000,
      },
      {
        trainId: 'orange-up-20260615-0910',
        line: 'orange',
        from: 'midstation',
        to: 'automotive-square',
        km: 15,
        departsMs: 40_000,
        arrivesMs: ARRIVES_MS,
      },
    ],
    entered: false,
    exited: false,
    refunded: false,
    offered: false,
    ...overrides,
  }
}

describe('simulator ticketing', () => {
  it('makes a code like the seeded ones: T plus 8 characters', () => {
    const rand = mulberry32(7)
    const code = simTicketCode(rand)
    expect(code).toMatch(/^T[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/)
    // Deterministic: the same seed gives the same code.
    expect(simTicketCode(mulberry32(7))).toBe(code)
  })

  it('walks the ticket through enter and exit', () => {
    const ticket = makeTicket()
    expect(ticketAction(ticket, DEPARTS_MS - 1)).toBe('none')
    expect(ticketAction(ticket, DEPARTS_MS)).toBe('enter')

    ticket.entered = true
    expect(ticketAction(ticket, DEPARTS_MS + 1)).toBe('none')
    expect(ticketAction(ticket, ARRIVES_MS - 1)).toBe('none')
    expect(ticketAction(ticket, ARRIVES_MS)).toBe('exit')

    ticket.exited = true
    expect(ticketAction(ticket, ARRIVES_MS + 1)).toBe('none')
  })

  it('never acts on a refunded or finished ticket', () => {
    expect(ticketAction(makeTicket({ refunded: true }), DEPARTS_MS + 1)).toBe('none')
    expect(ticketAction(makeTicket({ entered: true, exited: true }), ARRIVES_MS + 1)).toBe('none')
  })

  it('refunds only before the first train leaves and before entering', () => {
    const valid = makeTicket()
    expect(canRefund(valid, DEPARTS_MS - 1)).toBe(true)
    expect(canRefund(valid, DEPARTS_MS)).toBe(false)
    expect(canRefund(makeTicket({ entered: true }), DEPARTS_MS - 1)).toBe(false)
    expect(canRefund(makeTicket({ refunded: true }), DEPARTS_MS - 1)).toBe(false)
  })

  it('keeps every train of a journey under the per-train limit', () => {
    const journey: JourneyPlan = {
      legs: [
        { trainId: 'train-a', line: 'orange', from: 'khapri', to: 'mid', departs: '2026-06-15T09:00:00Z', arrives: '2026-06-15T09:10:00Z', km: 5 },
        { trainId: 'train-b', line: 'orange', from: 'mid', to: 'end', departs: '2026-06-15T09:15:00Z', arrives: '2026-06-15T09:25:00Z', km: 12 },
      ],
      km: 12,
      amount: 60,
    }
    const limit = 150
    expect(journeyHasCapacity(journey, new Map([['train-a', 149], ['train-b', 0]]), limit)).toBe(true)
    expect(journeyHasCapacity(journey, new Map([['train-a', 149], ['train-b', 150]]), limit)).toBe(false)
    // Trains with no recorded sales count as free.
    expect(journeyHasCapacity(journey, new Map(), limit)).toBe(true)
    expect(journeyHasCapacity(journey, new Map([['train-b', limit]]), limit)).toBe(false)
  })

  it('buys far more at the morning peak than at night', () => {
    const samples = 4_000
    const countBuys = (at: Date, seed: number): number => {
      const rand = mulberry32(seed)
      let buys = 0
      for (let i = 0; i < samples; i++) {
        if (shouldBuyTicket(rand, at)) buys++
      }
      return buys
    }
    // 09:00 India time and 03:00 India time on the same India day.
    const peak = countBuys(new Date('2026-06-15T03:30:00Z'), 42)
    const night = countBuys(new Date('2026-06-14T21:30:00Z'), 43)
    expect(peak).toBeGreaterThan(100)
    expect(night).toBeLessThan(60)
    expect(peak).toBeGreaterThan(night * 3)
  })

  it('never acts on or refunds an offered ticket', () => {
    expect(ticketAction(makeTicket({ offered: true }), DEPARTS_MS + 1)).toBe('none')
    expect(canRefund(makeTicket({ offered: true }), DEPARTS_MS - 1)).toBe(false)
  })

  it('offers and buys far more at the peak than at night', () => {
    const samples = 4_000
    const count = (fn: (rand: () => number, at: Date) => boolean, at: Date, seed: number): number => {
      const rand = mulberry32(seed)
      let hits = 0
      for (let i = 0; i < samples; i++) {
        if (fn(rand, at)) hits++
      }
      return hits
    }
    const peak = new Date('2026-06-15T03:30:00Z')
    const night = new Date('2026-06-14T21:30:00Z')
    const offerPeak = count(shouldOfferTicket, peak, 51)
    const offerNight = count(shouldOfferTicket, night, 52)
    expect(offerPeak).toBeGreaterThan(offerNight)
    const buyPeak = count(shouldBuyOffer, peak, 53)
    const buyNight = count(shouldBuyOffer, night, 54)
    expect(buyPeak).toBeGreaterThan(buyNight)
    // The market stays small: both chances are far below the ticket-buying chance.
    expect(offerPeak).toBeLessThan(30)
    expect(buyPeak).toBeLessThan(80)
  })

  it('tries to buy a user offer now and then, more at the peak', () => {
    const samples = 4_000
    const count = (at: Date, seed: number): number => {
      const rand = mulberry32(seed)
      let hits = 0
      for (let i = 0; i < samples; i++) {
        if (shouldBuyUserOffer(rand, at)) hits++
      }
      return hits
    }
    const peak = count(new Date('2026-06-15T03:30:00Z'), 55)
    const night = count(new Date('2026-06-14T21:30:00Z'), 56)
    expect(peak).toBeGreaterThan(night)
    // Now and then, not every tick: well below the 1% ceiling of the peak hour.
    expect(peak).toBeLessThan(60)
    expect(night).toBeLessThan(20)
  })

  it('fills the market during the day and leaves it quiet at night', () => {
    // 09:00 India time: the market holds most of its offers...
    expect(marketOfferTarget(new Date('2026-06-15T03:30:00Z'))).toBeGreaterThanOrEqual(4)
    // ...and nothing at 03:00 India time, when the market would be empty anyway.
    expect(marketOfferTarget(new Date('2026-06-14T21:30:00Z'))).toBe(0)
  })
})

describe('simulator market', () => {
  const TAG = 'simmarketttest'
  let db: TestDatabase

  beforeAll(async () => {
    db = await createTestDatabase(TAG)
  }, 60_000)

  afterAll(async () => {
    await dropTestDatabase(db, TAG)
  }, 30_000)

  it('offers an unused ticket and a passenger buys it with a fresh code', async () => {
    const rand = mulberry32(11)
    const bought = await buySimTicket(db.pool, rand, new Date(), 150)
    expect(bought).not.toBeNull()
    const ticket = bought as SimTicket

    expect(await offerSimTicket(db.pool, ticket)).toBe(true)
    expect(ticket.offered).toBe(true)
    // A second offer on the same ticket changes nothing.
    expect(await offerSimTicket(db.pool, ticket)).toBe(false)

    const buyer = await buySimOffer(db.pool, rand)
    expect(buyer).not.toBeNull()
    expect(buyer?.id).toBe(ticket.id)
    expect(buyer?.code).not.toBe(ticket.code)
    expect(buyer?.legs.map((leg) => leg.trainId)).toEqual(ticket.legs.map((leg) => leg.trainId))

    const fresh = await db.pool.query<{ status: string; code: string; user_id: string | null }>(
      `SELECT status, code, user_id FROM tickets WHERE id = $1`,
      [ticket.id],
    )
    expect(fresh.rows[0].status).toBe('valid')
    expect(fresh.rows[0].code).toBe(buyer?.code)
    // The bought ticket keeps the anonymous owner, so no wallet is credited.
    expect(fresh.rows[0].user_id).toBeNull()
  }, 60_000)

  it('buys nothing when there is no anonymous offer', async () => {
    const rand = mulberry32(12)
    expect(await buySimOffer(db.pool, rand)).toBeNull()
  }, 30_000)

  it('removes offers whose train has left and refills the market', async () => {
    const rand = mulberry32(21)
    const now = new Date()
    const ticket = await buySimTicket(db.pool, rand, now, 10_000)
    expect(ticket).not.toBeNull()
    const stale = ticket as SimTicket
    // Put the ticket on the market, then let its first train leave.
    expect(await offerSimTicket(db.pool, stale)).toBe(true)
    await db.pool.query(
      `UPDATE ticket_legs SET departs = now() - interval '1 hour', arrives = now() - interval '30 minutes' WHERE ticket_id = $1`,
      [stale.id],
    )
    const created = await keepMarketAlive(db.pool, rand, now, 10_000)
    // The stale offer is gone...
    const remaining = await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM tickets WHERE id = $1`, [stale.id])
    expect(remaining.rows[0].n).toBe(0)
    // ...and the market holds the daily target of fresh offers, none of them on a
    // station pair another open offer already covers.
    const open = await db.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n
       FROM tickets t
       WHERE t.status = 'offered' AND t.user_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM ticket_legs tl WHERE tl.ticket_id = t.id AND tl.departs <= $1)`,
      [now],
    )
    expect(open.rows[0].n).toBe(marketOfferTarget(now))
    const pairs = new Set(created.map((offer) => `${offer.from}->${offer.to}`))
    expect(pairs.size).toBe(created.length)
  }, 60_000)

  it('buys one of the user offers and pays the seller', async () => {
    const rand = mulberry32(22)
    const userRes = await db.pool.query<{ id: string; balance: number }>(
      `SELECT u.id, w.balance FROM users u JOIN wallets w ON w.user_id = u.id WHERE u.username = 'demouser'`,
    )
    expect(userRes.rows).toHaveLength(1)
    const user = userRes.rows[0]
    // Put one of the user's tickets on the market.
    const ticket = await buySimTicket(db.pool, rand, new Date(), 10_000)
    expect(ticket).not.toBeNull()
    const own = ticket as SimTicket
    await db.pool.query(`UPDATE tickets SET user_id = $1 WHERE id = $2`, [user.id, own.id])
    expect(await offerSimTicket(db.pool, own)).toBe(true)

    const bought = await buyUserOffer(db.pool, rand)
    expect(bought).not.toBeNull()
    expect(bought?.id).toBe(own.id)
    expect(bought?.code).not.toBe(own.code)

    // The ticket is valid and anonymous again, with a fresh code.
    const fresh = await db.pool.query<{ status: string; user_id: string | null; code: string }>(
      `SELECT status, user_id, code FROM tickets WHERE id = $1`,
      [own.id],
    )
    expect(fresh.rows[0].status).toBe('valid')
    expect(fresh.rows[0].user_id).toBeNull()
    expect(fresh.rows[0].code).toBe(bought?.code)

    // The seller is paid: the balance grew by the price and one entry records the sale.
    const after = await db.pool.query<{ balance: number }>(`SELECT balance FROM wallets WHERE user_id = $1`, [user.id])
    expect(after.rows[0].balance).toBe(user.balance + own.amount)
    const entries = await db.pool.query<{ kind: string; amount: number }>(
      `SELECT kind, amount FROM wallet_entries WHERE user_id = $1 AND ticket_id = $2`,
      [user.id, own.id],
    )
    expect(entries.rows).toHaveLength(1)
    expect(entries.rows[0].kind).toBe('offer_sale')
    expect(entries.rows[0].amount).toBe(own.amount)
  }, 60_000)
})