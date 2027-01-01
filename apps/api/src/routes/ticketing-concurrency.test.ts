import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Hono } from 'hono'
import { journeysAt } from '@twin/shared'
import type { AppEnv } from '../http/env'
import { hashPassword } from '../auth/password'
import { createTestDatabase, dropTestDatabase, type TestDatabase } from '../test/db'
import { createTestApp, jsonOf, signIn } from '../test/helpers'

const TAG = 'ticketstorm'
const PASSWORD = 'stormpass'
const CAP = 4
const FROM = 'khapri'
const TO = 'automotive-square'

const BUYERS = ['storm-p1', 'storm-p2', 'storm-p3', 'storm-p4', 'storm-p5', 'storm-p6']
const REFUND_USER = 'storm-r1'
const SELLER_USER = 'storm-s1'
const RESALE_BUYER = 'storm-b1'
const ALL_USERS = [...BUYERS, REFUND_USER, SELLER_USER, RESALE_BUYER]

let db: TestDatabase
let app: Hono<AppEnv>
const cookies = new Map<string, string>()

let refundTicketId = ''
let offerTicketId = ''
let purchaseTrainIds: string[] = []
let soldBefore = 0

beforeAll(async () => {
  // A pool of 8 matches the production pool: the 90 requests queue on it, and
  // the postgres server only allows around 14 client connections in total.
  db = await createTestDatabase(TAG, 8)
  app = createTestApp(db)

  for (const username of ALL_USERS) {
    const hash = await hashPassword(PASSWORD)
    const user = await db.pool.query<{ id: string }>(
      `INSERT INTO users (username, password_hash, role) VALUES ($1, $2, 'passenger') RETURNING id`,
      [username, hash],
    )
    const userId = user.rows[0].id
    cookies.set(username, (await signIn(app, username, PASSWORD)) ?? '')
    await db.pool.query(`INSERT INTO wallets (user_id, balance) VALUES ($1, 500)`, [userId])
    await db.pool.query(`INSERT INTO wallet_entries (user_id, amount, kind) VALUES ($1, 500, 'seed')`, [userId])
  }

  const superadmin = (await signIn(app, 'superadmin', 'superadmin')) ?? ''
  const capRes = await app.request('/api/settings', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', cookie: superadmin },
    body: JSON.stringify({ ticketsPerTrain: CAP }),
  })
  expect(capRes.status).toBe(200)

  const refundOwner = (await db.pool.query<{ id: string }>(`SELECT id FROM users WHERE username = $1`, [REFUND_USER])).rows[0].id
  const seller = (await db.pool.query<{ id: string }>(`SELECT id FROM users WHERE username = $1`, [SELLER_USER])).rows[0].id
  refundTicketId = randomUUID()
  offerTicketId = randomUUID()
  await db.pool.query(
    `INSERT INTO tickets (id, user_id, from_station, to_station, amount, status, code, bought_at)
     VALUES ($1, $2, $3, $4, 20, 'valid', 'TREFUNDSTORM1', now())`,
    [refundTicketId, refundOwner, FROM, TO],
  )
  await db.pool.query(
    `INSERT INTO ticket_legs (id, ticket_id, line, train_id, from_station, to_station, departs, arrives, km)
     VALUES ($1, $2, 'orange', 'storm-refund-train', $3, $4, now() + interval '2 hours', now() + interval '3 hours', 5)`,
    [randomUUID(), refundTicketId, FROM, TO],
  )
  await db.pool.query(
    `INSERT INTO train_places (train_id, sold) VALUES ('storm-refund-train', 1) ON CONFLICT (train_id) DO UPDATE SET sold = 1`,
  )

  await db.pool.query(
    `INSERT INTO tickets (id, user_id, from_station, to_station, amount, status, code, bought_at)
     VALUES ($1, $2, $3, $4, 10, 'offered', 'TOFFERSTORM1', now())`,
    [offerTicketId, seller, FROM, TO],
  )
  await db.pool.query(
    `INSERT INTO ticket_legs (id, ticket_id, line, train_id, from_station, to_station, departs, arrives, km)
     VALUES ($1, $2, 'orange', 'storm-offer-train', $3, $4, now() + interval '2 hours', now() + interval '3 hours', 5)`,
    [randomUUID(), offerTicketId, FROM, TO],
  )

  const journeys = journeysAt(FROM, TO, new Date(), 5)
  purchaseTrainIds = journeys.length === 0 ? [] : journeys[0].legs.map((leg) => leg.trainId)
  if (purchaseTrainIds.length > 0) {
    const sold = await db.pool.query<{ sold: number }>(
      `SELECT sold FROM train_places WHERE train_id = ANY($1) ORDER BY train_id`,
      [purchaseTrainIds],
    )
    soldBefore = sold.rows.reduce((max, row) => Math.max(max, row.sold), 0)
  }
}, 60_000)

afterAll(async () => {
  await dropTestDatabase(db, TAG)
}, 30_000)

async function post(path: string, body: unknown, username: string): Promise<Response> {
  return app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: cookies.get(username) ?? '' },
    body: JSON.stringify(body),
  })
}

describe('storm: 30 purchases, 30 refunds and 30 resale buys at the same moment', () => {
  it('keeps places, balances and wallet entries consistent', async () => {
    const purchaseBodies = purchaseTrainIds.length === 0
      ? []
      : Array.from({ length: 30 }, (_, i) => ({
          username: BUYERS[i % BUYERS.length],
          body: { from: FROM, to: TO, trainIds: purchaseTrainIds, requestId: randomUUID() },
        }))
    const purchases = purchaseBodies.map(({ username, body }) => post('/api/tickets', body, username))
    const refunds = Array.from({ length: 30 }, () => post(`/api/tickets/${refundTicketId}/refund`, {}, REFUND_USER))
    const resales = Array.from({ length: 30 }, () => post(`/api/offers/${offerTicketId}/buy`, {}, RESALE_BUYER))

    const [purchaseResults, refundResults, resaleResults] = await Promise.all([
      Promise.all(purchases),
      Promise.all(refunds),
      Promise.all(resales),
    ])

    const all = [...purchaseResults, ...refundResults, ...resaleResults]
    const bad = all.filter((res) => res.status >= 500)
    if (bad.length > 0) {
      const bodies = await Promise.all(bad.map((res) => res.text()))
      console.log('failing responses:', bad.map((res, i) => `${res.status} ${bodies[i]}`).join(' | '))
      console.log('status counts:', JSON.stringify(all.reduce<Record<string, number>>((acc, res) => {
        acc[String(res.status)] = (acc[String(res.status)] ?? 0) + 1
        return acc
      }, {})))
    }
    expect(all.every((res) => res.status < 500)).toBe(true)

    const expectedPurchases = purchaseTrainIds.length === 0 ? 0 : Math.min(30, Math.max(0, CAP - soldBefore))
    expect(purchaseResults.filter((res) => res.status === 201).length).toBe(expectedPurchases)
    expect(refundResults.filter((res) => res.status === 200).length).toBe(1)
    expect(resaleResults.filter((res) => res.status === 200).length).toBe(1)

    // Places: never negative, never above the cap, and exactly the purchases on top of the start.
    const places = await db.pool.query<{ train_id: string; sold: number }>(`SELECT train_id, sold FROM train_places`)
    for (const row of places.rows) {
      expect(row.sold).toBeGreaterThanOrEqual(0)
      expect(row.sold).toBeLessThanOrEqual(CAP)
    }
    if (purchaseTrainIds.length > 0) {
      const purchasePlace = places.rows.find((row) => row.train_id === purchaseTrainIds[0])
      expect(purchasePlace?.sold).toBe(soldBefore + expectedPurchases)
    }

    // Balances match the sum of wallet entries for every user, and nothing went negative.
    for (const username of ALL_USERS) {
      const row = await db.pool.query<{ id: string }>(`SELECT id FROM users WHERE username = $1`, [username])
      const userId = row.rows[0].id
      const check = await db.pool.query<{ balance: number; entries: number }>(
        `SELECT w.balance, COALESCE(SUM(e.amount), 0)::int AS entries
         FROM wallets w LEFT JOIN wallet_entries e ON e.user_id = w.user_id
         WHERE w.user_id = $1 GROUP BY w.balance`,
        [userId],
      )
      expect(check.rows[0]?.balance).toBe(check.rows[0]?.entries)
      expect(check.rows[0]?.balance).toBeGreaterThanOrEqual(0)
    }

    // The single successful refund moved exactly 20 from the ticket to the wallet.
    const refunded = await db.pool.query<{ status: string }>(`SELECT status FROM tickets WHERE id = $1`, [refundTicketId])
    expect(refunded.rows[0]?.status).toBe('refunded')
    const refundEntries = await db.pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM wallet_entries WHERE kind = 'refund' AND amount = 20`,
    )
    expect(refundEntries.rows[0]?.count).toBe(1)

    // The single successful resale moved the offer to the buyer with a fresh code.
    const sold = await db.pool.query<{ status: string; user_id: string; code: string }>(`SELECT status, user_id, code FROM tickets WHERE id = $1`, [offerTicketId])
    expect(sold.rows[0]?.status).toBe('valid')
    expect(sold.rows[0]?.code).not.toBe('TOFFERSTORM1')
    const buyerRow = await db.pool.query<{ id: string }>(`SELECT id FROM users WHERE username = $1`, [RESALE_BUYER])
    expect(sold.rows[0]?.user_id).toBe(buyerRow.rows[0].id)
    const transferEntries = await db.pool.query<{ kind: string; amount: number }>(
      `SELECT kind, amount FROM wallet_entries WHERE ticket_id = $1 AND kind IN ('offer_buy', 'offer_sale') ORDER BY kind`,
      [offerTicketId],
    )
    expect(transferEntries.rows).toEqual([{ kind: 'offer_buy', amount: -10 }, { kind: 'offer_sale', amount: 10 }])

    // A repeated purchase requestId returns the original ticket without charging again.
    const successIndex = purchaseResults.findIndex((res) => res.status === 201)
    if (successIndex >= 0) {
      const replay = await post('/api/tickets', purchaseBodies[successIndex].body, purchaseBodies[successIndex].username)
      expect(replay.status).toBe(200)
      const replayTicket = ((await jsonOf(replay)).ticket) as Record<string, unknown>
      const firstTicket = (await jsonOf(purchaseResults[successIndex])).ticket as Record<string, unknown>
      expect(replayTicket.id).toBe(firstTicket.id)
      expect(replayTicket.code).toBe(firstTicket.code)
    }
  }, 120_000)
})