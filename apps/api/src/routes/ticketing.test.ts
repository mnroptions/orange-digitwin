import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Hono } from 'hono'
import { fareAmount, journeysAt } from '@twin/shared'
import type { AppEnv } from '../http/env'
import { hashPassword } from '../auth/password'
import { createTestDatabase, dropTestDatabase, type TestDatabase } from '../test/db'
import { createTestApp, jsonOf, signIn } from '../test/helpers'

const TAG = 'ticketingtest'

let db: TestDatabase
let app: Hono<AppEnv>
let passengerCookie = ''
let operatorCookie = ''
let superadminCookie = ''
let passengerId = ''
let operatorId = ''

const FROM = 'khapri'
const TO = 'automotive-square'
const CROSS_TO = 'prajapati-nagar'

beforeAll(async () => {
  db = await createTestDatabase(TAG)
  app = createTestApp(db)
  passengerCookie = (await signIn(app, 'demouser', 'demouser')) ?? ''
  operatorCookie = (await signIn(app, 'demoadmin', 'demoadmin')) ?? ''
  superadminCookie = (await signIn(app, 'superadmin', 'superadmin')) ?? ''
  const users = await db.pool.query<{ id: string; username: string }>(`SELECT id, username FROM users`)
  for (const row of users.rows) {
    if (row.username === 'demouser') passengerId = row.id
    if (row.username === 'demoadmin') operatorId = row.id
  }
}, 60_000)

afterAll(async () => {
  await dropTestDatabase(db, TAG)
}, 30_000)

async function get(path: string, cookie: string = passengerCookie): Promise<Response> {
  return app.request(path, { headers: { cookie } })
}

async function post(path: string, body: unknown, cookie: string = passengerCookie): Promise<Response> {
  return app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  })
}

async function del(path: string, cookie: string = passengerCookie): Promise<Response> {
  return app.request(path, { method: 'DELETE', headers: { cookie } })
}

async function balanceOf(userId: string): Promise<number> {
  const res = await db.pool.query<{ balance: number }>(`SELECT balance FROM wallets WHERE user_id = $1`, [userId])
  return res.rows[0]?.balance ?? 0
}

/** Inserts a ticket with one leg between two stations, departing at an offset from now. */
async function insertTestTicket(opts: {
  id: string
  userId: string | null
  from: string
  to: string
  amount: number
  status: string
  code: string
  trainId: string
  departsOffsetMs: number
  arrivesOffsetMs: number
}): Promise<void> {
  const departs = new Date(Date.now() + opts.departsOffsetMs)
  const arrives = new Date(Date.now() + opts.arrivesOffsetMs)
  await db.pool.query(
    `INSERT INTO tickets (id, user_id, from_station, to_station, amount, status, code, bought_at, request_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, now(), $8)`,
    [opts.id, opts.userId, opts.from, opts.to, opts.amount, opts.status, opts.code, randomUUID()],
  )
  await db.pool.query(
    `INSERT INTO ticket_legs (id, ticket_id, line, train_id, from_station, to_station, departs, arrives, km)
     VALUES ($1, $2, 'orange', $3, $4, $5, $6, $7, 5)`,
    [randomUUID(), opts.id, opts.trainId, opts.from, opts.to, departs, arrives],
  )
}

describe('fare and journeys', () => {
  it('prices a same-line journey', async () => {
    const res = await get(`/api/fare?from=${FROM}&to=${TO}`)
    expect(res.status).toBe(200)
    const body = await jsonOf(res)
    expect(body.km).toBeGreaterThan(0)
    expect(body.amount).toBe(fareAmount(body.km as number))
    expect(body.legs).toBe(1)
  })

  it('prices a two-leg journey through the interchange', async () => {
    const res = await get(`/api/fare?from=${FROM}&to=${CROSS_TO}`)
    expect(res.status).toBe(200)
    const body = await jsonOf(res)
    expect(body.legs).toBe(2)
    expect(body.amount).toBe(fareAmount(body.km as number))
  })

  it('rejects the same station on both ends', async () => {
    const res = await get(`/api/fare?from=${FROM}&to=${FROM}`)
    expect(res.status).toBe(400)
    expect((await jsonOf(res)).error).toBe('Stations must be different')
  })

  it('rejects unknown stations', async () => {
    const res = await get('/api/fare?from=nowhere&to=also-nowhere')
    expect(res.status).toBe(400)
    expect((await jsonOf(res)).error).toBe('Unknown station')
  })

  it('lists the next journeys with free places', async () => {
    const res = await get(`/api/journeys?from=${FROM}&to=${TO}`)
    expect(res.status).toBe(200)
    const body = await jsonOf(res)
    const journeys = body.journeys as Array<Record<string, unknown>>
    expect(journeys.length).toBe(journeysAt(FROM, TO, new Date(), 5).length)
    for (const journey of journeys) {
      expect(journey.amount).toBeGreaterThan(0)
      expect(journey.left).toBeGreaterThanOrEqual(0)
      const legs = journey.legs as Array<Record<string, unknown>>
      expect(legs.length).toBeGreaterThanOrEqual(1)
      for (const leg of legs) {
        expect(leg.trainId).toBeTruthy()
        expect(leg.departs).toBeTruthy()
        expect(leg.arrives).toBeTruthy()
      }
    }
  })

  it('honours a fixed at parameter', async () => {
    const res = await get(`/api/journeys?from=${FROM}&to=${CROSS_TO}&at=2026-06-01T01:00:00Z`)
    expect(res.status).toBe(200)
    const body = await jsonOf(res)
    const journeys = body.journeys as Array<Record<string, unknown>>
    expect(journeys.length).toBe(5)
    for (const journey of journeys) {
      const legs = journey.legs as Array<Record<string, unknown>>
      expect(legs.length).toBe(2)
      expect(legs[0].to).toBe('sitabuldi')
    }
  })

  it('rejects an invalid at parameter', async () => {
    const res = await get(`/api/journeys?from=${FROM}&to=${TO}&at=not-a-date`)
    expect(res.status).toBe(400)
    expect((await jsonOf(res)).error).toBe('Invalid at')
  })

  it('requires a sign-in', async () => {
    const res = await app.request('/api/fare?from=khapri&to=automotive-square')
    expect(res.status).toBe(401)
  })
})

describe('purchase', () => {
  it('buys a ticket when the service is open', async () => {
    const journeys = journeysAt(FROM, TO, new Date(), 5)
    const before = await balanceOf(passengerId)
    const res = await post('/api/tickets', { from: FROM, to: TO, trainIds: journeys[0]?.legs.map((leg) => leg.trainId), requestId: randomUUID() })
    if (journeys.length === 0) {
      expect(res.status).toBe(409)
      return
    }
    expect(res.status).toBe(201)
    const body = await jsonOf(res)
    const ticket = body.ticket as Record<string, unknown>
    expect(ticket.status).toBe('valid')
    expect(String(ticket.code)).toMatch(/^T[A-HJ-NP-Z2-9]{8}$/)
    const legs = ticket.legs as Array<Record<string, unknown>>
    expect(legs.length).toBe(journeys[0].legs.length)
    expect(body.balance).toBe(before - (ticket.amount as number))
    expect(await balanceOf(passengerId)).toBe(before - (ticket.amount as number))
  })

  it('returns the same ticket for a repeated requestId', async () => {
    const journeys = journeysAt(FROM, TO, new Date(), 5)
    if (journeys.length === 0) return
    const requestId = randomUUID()
    const body = { from: FROM, to: TO, trainIds: journeys[0].legs.map((leg) => leg.trainId), requestId }
    const first = await post('/api/tickets', body)
    const second = await post('/api/tickets', body)
    expect(first.status).toBe(201)
    expect(second.status).toBe(200)
    const firstTicket = (await jsonOf(first)).ticket as Record<string, unknown>
    const secondTicket = (await jsonOf(second)).ticket as Record<string, unknown>
    expect(secondTicket.id).toBe(firstTicket.id)
  })

  it('refuses another user reusing the requestId', async () => {
    const journeys = journeysAt(FROM, TO, new Date(), 5)
    if (journeys.length === 0) return
    const requestId = randomUUID()
    const body = { from: FROM, to: TO, trainIds: journeys[0].legs.map((leg) => leg.trainId), requestId }
    // The passenger buys with this requestId...
    const first = await post('/api/tickets', body, passengerCookie)
    expect(first.status).toBe(201)
    const firstTicket = (await jsonOf(first)).ticket as Record<string, unknown>
    // ...then a different signed-in user reuses the same requestId. It must not get the
    // passenger's ticket back, and must not buy a second one: answer 409.
    const other = await post('/api/tickets', body, operatorCookie)
    expect(other.status).toBe(409)
    expect((await jsonOf(other)).error).toBe('Request id was used by another purchase')
    // The operator's wallet is untouched by the refused purchase.
    const balance = await balanceOf(operatorId)
    expect(balance).toBe(500)
    // A re-send by the original owner still answers 200 with the same ticket.
    const again = await post('/api/tickets', body, passengerCookie)
    expect(again.status).toBe(200)
    expect(((await jsonOf(again)).ticket as Record<string, unknown>).id).toBe(firstTicket.id)
  })

  it('rejects unknown and equal stations', async () => {
    expect((await post('/api/tickets', { from: 'nowhere', to: 'nowhere-2', trainIds: ['x'], requestId: randomUUID() })).status).toBe(400)
    const res = await post('/api/tickets', { from: FROM, to: FROM, trainIds: ['x'], requestId: randomUUID() })
    expect(res.status).toBe(400)
    expect((await jsonOf(res)).error).toBe('Stations must be different')
  })

  it('rejects a train combination that does not run', async () => {
    const res = await post('/api/tickets', { from: FROM, to: TO, trainIds: ['no-such-train'], requestId: randomUUID() })
    expect(res.status).toBe(409)
    expect((await jsonOf(res)).error).toBe('No such journey')
  })

  it('buys the next morning journey after the last train', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      // 23:30 India time on 2026-06-15: today's service has ended, so the
      // next journeys are tomorrow morning's.
      vi.setSystemTime(new Date('2026-06-15T18:00:00Z'))
      const journeys = journeysAt(FROM, TO, new Date(), 5)
      expect(journeys.length).toBe(5)
      const res = await post('/api/tickets', {
        from: FROM,
        to: TO,
        trainIds: journeys[0].legs.map((leg) => leg.trainId),
        requestId: randomUUID(),
      })
      expect(res.status).toBe(201)
      const body = await jsonOf(res)
      const ticket = body.ticket as Record<string, unknown>
      expect(ticket.status).toBe('valid')
      const legs = ticket.legs as Array<Record<string, unknown>>
      expect(legs.length).toBe(journeys[0].legs.length)
    } finally {
      vi.useRealTimers()
    }
  })

  it('buys a future journey beyond the next few departures', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      // 12:00 India time on 2026-06-15. The next few journeys are today's, but the
      // 10:00 train of tomorrow has not left yet and must be buyable.
      vi.setSystemTime(new Date('2026-06-15T06:30:00Z'))
      const future = journeysAt(FROM, TO, new Date('2026-06-16T04:30:00Z'), 1)
      expect(future.length).toBe(1)
      const res = await post('/api/tickets', {
        from: FROM,
        to: TO,
        trainIds: future[0].legs.map((leg) => leg.trainId),
        requestId: randomUUID(),
      })
      expect(res.status).toBe(201)
    } finally {
      vi.useRealTimers()
    }
  })

  it('returns the same ticket for a repeated requestId after the train left', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      // 11:30 India time on 2026-06-15: buy the 11:30 train, then move past its departure.
      vi.setSystemTime(new Date('2026-06-15T06:00:00Z'))
      const journeys = journeysAt(FROM, TO, new Date(), 5)
      expect(journeys.length).toBe(5)
      const requestId = randomUUID()
      const body = { from: FROM, to: TO, trainIds: journeys[0].legs.map((leg) => leg.trainId), requestId }
      const first = await post('/api/tickets', body)
      expect(first.status).toBe(201)
      const firstTicket = (await jsonOf(first)).ticket as Record<string, unknown>
      // 18:30 India time: the first leg has departed, but the same request must still
      // answer 200 with the same ticket instead of paying again.
      vi.setSystemTime(new Date('2026-06-15T13:00:00Z'))
      const again = await post('/api/tickets', body)
      expect(again.status).toBe(200)
      const againTicket = (await jsonOf(again)).ticket as Record<string, unknown>
      expect(againTicket.id).toBe(firstTicket.id)
    } finally {
      vi.useRealTimers()
    }
  })

  it('rejects a journey whose train has already left', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      // 12:00 India time on 2026-06-15: the 10:30 train left an hour and a half ago.
      vi.setSystemTime(new Date('2026-06-15T06:30:00Z'))
      const past = journeysAt(FROM, TO, new Date('2026-06-15T05:00:00Z'), 1)
      expect(past.length).toBe(1)
      const res = await post('/api/tickets', {
        from: FROM,
        to: TO,
        trainIds: past[0].legs.map((leg) => leg.trainId),
        requestId: randomUUID(),
      })
      expect(res.status).toBe(409)
      expect((await jsonOf(res)).error).toBe('Train has departed')
    } finally {
      vi.useRealTimers()
    }
  })

  it('stops selling at the train cap', async () => {
    const journeys = journeysAt(FROM, TO, new Date(), 5)
    if (journeys.length === 0) return
    const settings = (await jsonOf(await get('/api/settings', superadminCookie))).settings as Record<string, unknown>
    const trainIds = journeys[0].legs.map((leg) => leg.trainId as string)
    await db.pool.query(`UPDATE settings SET tickets_per_train = 1 WHERE id = true`)
    await db.pool.query(`DELETE FROM train_places WHERE train_id = ANY($1)`, [trainIds])
    const first = await post('/api/tickets', { from: FROM, to: TO, trainIds, requestId: randomUUID() })
    expect(first.status).toBe(201)
    const second = await post('/api/tickets', { from: FROM, to: TO, trainIds, requestId: randomUUID() })
    expect(second.status).toBe(409)
    expect((await jsonOf(second)).error).toBe('Train is sold out')
    await db.pool.query(`UPDATE settings SET tickets_per_train = $1 WHERE id = true`, [settings.ticketsPerTrain as number])
  })

  it('rejects a purchase above the wallet balance', async () => {
    const journeys = journeysAt(FROM, TO, new Date(), 5)
    if (journeys.length === 0) return
    await db.pool.query(`UPDATE wallets SET balance = 0 WHERE user_id = $1`, [passengerId])
    const res = await post('/api/tickets', { from: FROM, to: TO, trainIds: journeys[0].legs.map((leg) => leg.trainId), requestId: randomUUID() })
    expect(res.status).toBe(409)
    expect((await jsonOf(res)).error).toBe('Not enough money')
    await db.pool.query(`UPDATE wallets SET balance = 500 WHERE user_id = $1`, [passengerId])
  })

  it('requires a sign-in', async () => {
    const res = await app.request('/api/tickets', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ from: FROM, to: TO, trainIds: ['x'], requestId: randomUUID() }),
    })
    expect(res.status).toBe(401)
  })
})

describe('refund', () => {
  it('refunds a valid ticket before its first train leaves', async () => {
    const id = randomUUID()
    await db.pool.query(`INSERT INTO train_places (train_id, sold) VALUES ('refund-test-train', 1) ON CONFLICT (train_id) DO UPDATE SET sold = 1`)
    await insertTestTicket({
      id,
      userId: passengerId,
      from: FROM,
      to: TO,
      amount: 20,
      status: 'valid',
      code: 'TREFUNDTEST1',
      trainId: 'refund-test-train',
      departsOffsetMs: 2 * 3600_000,
      arrivesOffsetMs: 3 * 3600_000,
    })
    const before = await balanceOf(passengerId)
    const res = await post(`/api/tickets/${id}/refund`, {})
    expect(res.status).toBe(200)
    const body = await jsonOf(res)
    const ticket = body.ticket as Record<string, unknown>
    expect(ticket.status).toBe('refunded')
    expect(body.balance).toBe(before + 20)
    const sold = await db.pool.query<{ sold: number }>(`SELECT sold FROM train_places WHERE train_id = 'refund-test-train'`)
    expect(sold.rows[0]?.sold).toBe(0)
    const entries = await db.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM wallet_entries WHERE user_id = $1 AND kind = 'refund' AND amount = 20`,
      [passengerId],
    )
    expect(Number(entries.rows[0]?.count ?? '0')).toBe(1)
  })

  it('refuses a second refund of the same ticket', async () => {
    const found = await db.pool.query<{ id: string }>(`SELECT id FROM tickets WHERE code = 'TREFUNDTEST1'`)
    const res = await post(`/api/tickets/${found.rows[0].id}/refund`, {})
    expect(res.status).toBe(409)
    expect((await jsonOf(res)).error).toBe('Refund is not possible')
  })

  it('refuses a ticket of another user', async () => {
    const res = await post(`/api/tickets/${randomUUID()}/refund`, {})
    expect(res.status).toBe(404)
    expect((await jsonOf(res)).error).toBe('Ticket not found')
    const otherId = randomUUID()
    await insertTestTicket({
      id: otherId,
      userId: operatorId,
      from: FROM,
      to: TO,
      amount: 15,
      status: 'valid',
      code: 'TREFUNDTEST2',
      trainId: 'refund-test-train-2',
      departsOffsetMs: 2 * 3600_000,
      arrivesOffsetMs: 3 * 3600_000,
    })
    const res2 = await post(`/api/tickets/${otherId}/refund`, {})
    expect(res2.status).toBe(404)
  })

  it('rejects a malformed ticket id', async () => {
    const res = await post('/api/tickets/not-a-uuid/refund', {})
    expect(res.status).toBe(400)
    expect((await jsonOf(res)).error).toBe('Invalid ticket id')
  })

  it('refuses a refund after the first train has left', async () => {
    const id = randomUUID()
    await insertTestTicket({
      id,
      userId: passengerId,
      from: FROM,
      to: TO,
      amount: 20,
      status: 'valid',
      code: 'TREFUNDTEST3',
      trainId: 'refund-test-train-3',
      departsOffsetMs: -3600_000,
      arrivesOffsetMs: 3600_000,
    })
    const res = await post(`/api/tickets/${id}/refund`, {})
    expect(res.status).toBe(409)
    expect((await jsonOf(res)).error).toBe('Refund is not possible')
  })
})

describe('offers and resale', () => {
  it('offers a ticket and takes it back', async () => {
    const id = randomUUID()
    await insertTestTicket({
      id,
      userId: passengerId,
      from: FROM,
      to: TO,
      amount: 12,
      status: 'valid',
      code: 'TOFFERTEST1',
      trainId: 'offer-test-train',
      departsOffsetMs: 2 * 3600_000,
      arrivesOffsetMs: 3 * 3600_000,
    })
    const offered = await post(`/api/tickets/${id}/offer`, {})
    expect(offered.status).toBe(200)
    expect(((await jsonOf(offered)).ticket as Record<string, unknown>).status).toBe('offered')
    const again = await post(`/api/tickets/${id}/offer`, {})
    expect(again.status).toBe(409)
    expect((await jsonOf(again)).error).toBe('Only a valid ticket can be offered')
    const taken = await del(`/api/tickets/${id}/offer`)
    expect(taken.status).toBe(200)
    expect(((await jsonOf(taken)).ticket as Record<string, unknown>).status).toBe('valid')
    const twice = await del(`/api/tickets/${id}/offer`)
    expect(twice.status).toBe(409)
    expect((await jsonOf(twice)).error).toBe('This ticket is not offered')
  })

  it('lists open offers without their codes', async () => {
    const id = randomUUID()
    await insertTestTicket({
      id,
      userId: operatorId,
      from: FROM,
      to: CROSS_TO,
      amount: 10,
      status: 'offered',
      code: 'TOFFERTEST2',
      trainId: 'offer-test-train-2',
      departsOffsetMs: 2 * 3600_000,
      arrivesOffsetMs: 4 * 3600_000,
    })
    const ownId = randomUUID()
    await insertTestTicket({
      id: ownId,
      userId: passengerId,
      from: FROM,
      to: TO,
      amount: 10,
      status: 'offered',
      code: 'TOFFERTEST6',
      trainId: 'offer-test-train-6',
      departsOffsetMs: 2 * 3600_000,
      arrivesOffsetMs: 4 * 3600_000,
    })
    const res = await get('/api/offers')
    expect(res.status).toBe(200)
    const offers = (await jsonOf(res)).offers as Array<Record<string, unknown>>
    const offer = offers.find((o) => o.id === id)
    expect(offer).toBeDefined()
    expect(offer?.code).toBeUndefined()
    expect(offer?.mine).toBe(false)
    const mine = offers.find((o) => o.id === ownId)
    expect(mine).toBeDefined()
    expect(mine?.mine).toBe(true)
  })

  it('sells an offer to another user', async () => {
    const id = randomUUID()
    await insertTestTicket({
      id,
      userId: operatorId,
      from: FROM,
      to: TO,
      amount: 10,
      status: 'offered',
      code: 'TOFFERTEST3',
      trainId: 'offer-test-train-3',
      departsOffsetMs: 2 * 3600_000,
      arrivesOffsetMs: 3 * 3600_000,
    })
    const beforeBuyer = await balanceOf(passengerId)
    const beforeSeller = await balanceOf(operatorId)
    const res = await post(`/api/offers/${id}/buy`, {}, passengerCookie)
    expect(res.status).toBe(200)
    const body = await jsonOf(res)
    const ticket = body.ticket as Record<string, unknown>
    expect(ticket.status).toBe('valid')
    expect(ticket.code).not.toBe('TOFFERTEST3')
    expect(body.balance).toBe(beforeBuyer - 10)
    expect(await balanceOf(passengerId)).toBe(beforeBuyer - 10)
    expect(await balanceOf(operatorId)).toBe(beforeSeller + 10)
    const kinds = await db.pool.query<{ kind: string; amount: number }>(
      `SELECT kind, amount FROM wallet_entries WHERE ticket_id = $1 AND kind IN ('offer_buy', 'offer_sale')`,
      [id],
    )
    const byKind = new Map(kinds.rows.map((row) => [row.kind, row.amount]))
    expect(byKind.get('offer_buy')).toBe(-10)
    expect(byKind.get('offer_sale')).toBe(10)
  })

  it('refuses to buy an own or unavailable offer', async () => {
    const ownId = randomUUID()
    await insertTestTicket({
      id: ownId,
      userId: passengerId,
      from: FROM,
      to: TO,
      amount: 10,
      status: 'offered',
      code: 'TOFFERTEST4',
      trainId: 'offer-test-train-4',
      departsOffsetMs: 2 * 3600_000,
      arrivesOffsetMs: 3 * 3600_000,
    })
    const own = await post(`/api/offers/${ownId}/buy`, {}, passengerCookie)
    expect(own.status).toBe(409)
    expect((await jsonOf(own)).error).toBe('This is your own offer')

    const unknown = await post(`/api/offers/${randomUUID()}/buy`, {}, passengerCookie)
    expect(unknown.status).toBe(404)
    expect((await jsonOf(unknown)).error).toBe('Offer not found')

    const notOfferedId = randomUUID()
    await insertTestTicket({
      id: notOfferedId,
      userId: operatorId,
      from: FROM,
      to: TO,
      amount: 10,
      status: 'valid',
      code: 'TOFFERTEST5',
      trainId: 'offer-test-train-5',
      departsOffsetMs: 2 * 3600_000,
      arrivesOffsetMs: 3 * 3600_000,
    })
    const notOffered = await post(`/api/offers/${notOfferedId}/buy`, {}, passengerCookie)
    expect(notOffered.status).toBe(409)
    expect((await jsonOf(notOffered)).error).toBe('Offer is no longer available')
  })
})

describe('wallet', () => {
  it('shows the balance and the entries', async () => {
    const res = await get('/api/wallet')
    expect(res.status).toBe(200)
    const body = await jsonOf(res)
    expect(typeof body.balance).toBe('number')
    const entries = body.entries as Array<Record<string, unknown>>
    expect(entries.length).toBeGreaterThan(0)
    const first = entries[0]
    expect(first.time).toBeTruthy()
    expect(typeof first.amount).toBe('number')
    expect(typeof first.kind).toBe('string')
    expect('ticketId' in first).toBe(true)
  })

  it('tops up within the limit', async () => {
    const before = await balanceOf(passengerId)
    const res = await post('/api/wallet/topup', { amount: 50 })
    expect(res.status).toBe(200)
    expect((await jsonOf(res)).balance).toBe(before + 50)
    const after = await get('/api/wallet')
    const body = await jsonOf(after)
    expect(body.balance).toBe(before + 50)
    const entries = body.entries as Array<Record<string, unknown>>
    expect(entries[entries.length - 1].kind).toBe('topup')
  })

  it('rejects other amounts', async () => {
    expect((await post('/api/wallet/topup', { amount: 300 })).status).toBe(400)
    expect((await post('/api/wallet/topup', {})).status).toBe(400)
  })

  it('refuses to cross the maximum balance', async () => {
    await db.pool.query(`UPDATE wallets SET balance = 4960 WHERE user_id = $1`, [passengerId])
    expect((await post('/api/wallet/topup', { amount: 50 })).status).toBe(409)
    expect((await jsonOf(await post('/api/wallet/topup', { amount: 50 }))).error).toBe('Wallet is full')
    expect((await post('/api/wallet/topup', { amount: 500 })).status).toBe(409)
    expect(await balanceOf(passengerId)).toBe(4960)
    await db.pool.query(`UPDATE wallets SET balance = 500 WHERE user_id = $1`, [passengerId])
  })
})

describe('gates', () => {
  it('records entry and exit of a ticket', async () => {
    const id = randomUUID()
    await insertTestTicket({
      id,
      userId: passengerId,
      from: FROM,
      to: TO,
      amount: 15,
      status: 'valid',
      code: 'TGATEST1',
      trainId: 'gate-test-train',
      departsOffsetMs: 3600_000,
      arrivesOffsetMs: 2 * 3600_000,
    })
    const wrongStation = await post('/api/gates', { code: 'TGATEST1', stationId: 'some-other-station', direction: 'enter' })
    expect(wrongStation.status).toBe(409)
    expect((await jsonOf(wrongStation)).error).toBe('Wrong station for entering')

    const entered = await post('/api/gates', { code: 'TGATEST1', stationId: FROM, direction: 'enter' })
    expect(entered.status).toBe(200)
    expect(((await jsonOf(entered)).ticket as Record<string, unknown>).status).toBe('inside')
    const events = await db.pool.query<{ result: string; reason: string | null }>(
      `SELECT result, reason FROM gate_events WHERE ticket_id = $1`,
      [id],
    )
    const refused = events.rows.filter((row) => row.result === 'refused')
    expect(refused.length).toBe(1)
    expect(refused[0]?.reason).toBe('Wrong station for entering')
    expect(events.rows.filter((row) => row.result === 'entered').length).toBe(1)

    const enteredAgain = await post('/api/gates', { code: 'TGATEST1', stationId: FROM, direction: 'enter' })
    expect(enteredAgain.status).toBe(409)
    expect((await jsonOf(enteredAgain)).error).toBe('Ticket already entered')

    const wrongExit = await post('/api/gates', { code: 'TGATEST1', stationId: FROM, direction: 'exit' })
    expect(wrongExit.status).toBe(409)
    expect((await jsonOf(wrongExit)).error).toBe('Wrong station for exiting')

    const exited = await post('/api/gates', { code: 'TGATEST1', stationId: TO, direction: 'exit' })
    expect(exited.status).toBe(200)
    expect(((await jsonOf(exited)).ticket as Record<string, unknown>).status).toBe('used')

    const usedAgain = await post('/api/gates', { code: 'TGATEST1', stationId: TO, direction: 'exit' })
    expect(usedAgain.status).toBe(409)
    expect((await jsonOf(usedAgain)).error).toBe('Ticket already used')
  })

  it('refuses an unknown or foreign code', async () => {
    const unknown = await post('/api/gates', { code: 'TUNKNOWN123', stationId: FROM, direction: 'enter' })
    expect(unknown.status).toBe(404)
    expect((await jsonOf(unknown)).error).toBe('Ticket not found')

    const foreignId = randomUUID()
    await insertTestTicket({
      id: foreignId,
      userId: operatorId,
      from: FROM,
      to: TO,
      amount: 15,
      status: 'valid',
      code: 'TGATEST2',
      trainId: 'gate-test-train-2',
      departsOffsetMs: 3600_000,
      arrivesOffsetMs: 2 * 3600_000,
    })
    const foreign = await post('/api/gates', { code: 'TGATEST2', stationId: FROM, direction: 'enter' })
    expect(foreign.status).toBe(404)
  })

  it('lets an operator gate every ticket', async () => {
    const id = randomUUID()
    await insertTestTicket({
      id,
      userId: passengerId,
      from: FROM,
      to: TO,
      amount: 15,
      status: 'valid',
      code: 'TGATEST5',
      trainId: 'gate-test-train-5',
      departsOffsetMs: 3600_000,
      arrivesOffsetMs: 2 * 3600_000,
    })
    const entered = await post('/api/gates', { code: 'TGATEST5', stationId: FROM, direction: 'enter' }, operatorCookie)
    expect(entered.status).toBe(200)
    expect(((await jsonOf(entered)).ticket as Record<string, unknown>).status).toBe('inside')
    const exited = await post('/api/gates', { code: 'TGATEST5', stationId: TO, direction: 'exit' }, operatorCookie)
    expect(exited.status).toBe(200)
    expect(((await jsonOf(exited)).ticket as Record<string, unknown>).status).toBe('used')
    const again = await post('/api/gates', { code: 'TGATEST5', stationId: TO, direction: 'exit' }, operatorCookie)
    expect(again.status).toBe(409)
    expect((await jsonOf(again)).error).toBe('Ticket already used')
  })

  it('refuses exit before entering and entry after refund', async () => {
    const exitId = randomUUID()
    await insertTestTicket({
      id: exitId,
      userId: passengerId,
      from: FROM,
      to: TO,
      amount: 15,
      status: 'valid',
      code: 'TGATEST3',
      trainId: 'gate-test-train-3',
      departsOffsetMs: 3600_000,
      arrivesOffsetMs: 2 * 3600_000,
    })
    const exitRes = await post('/api/gates', { code: 'TGATEST3', stationId: TO, direction: 'exit' })
    expect(exitRes.status).toBe(409)
    expect((await jsonOf(exitRes)).error).toBe('Ticket not entered yet')

    const refundId = randomUUID()
    await insertTestTicket({
      id: refundId,
      userId: passengerId,
      from: FROM,
      to: TO,
      amount: 15,
      status: 'refunded',
      code: 'TGATEST4',
      trainId: 'gate-test-train-4',
      departsOffsetMs: 3600_000,
      arrivesOffsetMs: 2 * 3600_000,
    })
    const refundRes = await post('/api/gates', { code: 'TGATEST4', stationId: FROM, direction: 'enter' })
    expect(refundRes.status).toBe(409)
    expect((await jsonOf(refundRes)).error).toBe('Ticket was refunded')
  })
})

describe('flow', () => {
  it('counts entries, exits and pairs', async () => {
    const beforeRes = await get('/api/flow?hours=168')
    expect(beforeRes.status).toBe(200)
    const before = await jsonOf(beforeRes)
    const beforeStations = before.stations as Array<Record<string, unknown>>
    expect(beforeStations.some((s) => s.id === FROM)).toBe(true)

    const ticketId = randomUUID()
    await insertTestTicket({
      id: ticketId,
      userId: passengerId,
      from: FROM,
      to: TO,
      amount: 15,
      status: 'valid',
      code: 'TFLOWTEST1',
      trainId: 'flow-test-train',
      departsOffsetMs: -3600_000,
      arrivesOffsetMs: -1800_000,
    })
    await db.pool.query(
      `INSERT INTO gate_events (id, time, ticket_id, user_id, station_id, direction, result, reason)
       VALUES ($1, now() - interval '2 hours', $2, $3, $4, 'enter', 'entered', NULL),
              ($5, now() - interval '1 hour', $2, $3, $6, 'exit', 'exited', NULL)`,
      [randomUUID(), ticketId, passengerId, FROM, randomUUID(), TO],
    )

    const afterRes = await get('/api/flow?hours=168')
    const after = await jsonOf(afterRes)
    const afterStations = after.stations as Array<Record<string, unknown>>
    const fromBefore = beforeStations.find((s) => s.id === FROM)
    const toBefore = beforeStations.find((s) => s.id === TO)
    const fromAfter = afterStations.find((s) => s.id === FROM)
    const toAfter = afterStations.find((s) => s.id === TO)
    expect(Number(fromAfter?.entries)).toBe(Number(fromBefore?.entries) + 1)
    expect(Number(toAfter?.exits)).toBe(Number(toBefore?.exits) + 1)

    const pairs = after.pairs as Array<Record<string, unknown>>
    const pair = pairs.find((p) => p.from === FROM && p.to === TO)
    expect(pair).toBeDefined()
    expect(Number(pair?.count)).toBeGreaterThanOrEqual(1)
  })

  it('rejects out-of-range hours', async () => {
    expect((await get('/api/flow?hours=0')).status).toBe(400)
    expect((await get('/api/flow?hours=200')).status).toBe(400)
  })

  it('rejects an out-of-range hour', async () => {
    expect((await get('/api/flow?hours=168&hour=24')).status).toBe(400)
    expect((await get('/api/flow?hours=168&hour=-1')).status).toBe(400)
    expect((await get('/api/flow?hours=168&hour=12')).status).toBe(200)
  })

  it('filters gate events by the hour of the India day', async () => {
    const ticketId = randomUUID()
    await insertTestTicket({
      id: ticketId, userId: passengerId, from: FROM, to: TO, amount: 15, status: 'valid',
      code: 'TFLOWHOUR', trainId: 'flow-hour-train', departsOffsetMs: -3600_000, arrivesOffsetMs: -1800_000,
    })
    // India is UTC+5:30, so the India hour of a moment is its UTC hour shifted by 5:30.
    const now = new Date()
    const hour = new Date(now.getTime() + 5.5 * 3600_000).getUTCHours()
    const other = (hour + 1) % 24
    const entriesAt = async (h: number): Promise<number> => {
      const res = await jsonOf(await get(`/api/flow?hours=168&hour=${h}`))
      const stations = res.stations as Array<Record<string, unknown>>
      return Number(stations.find((s) => s.id === FROM)?.entries ?? 0)
    }
    const baseHour = await entriesAt(hour)
    const baseOther = await entriesAt(other)
    // One entry at the present instant, which lies in the India hour `hour`.
    await db.pool.query(
      `INSERT INTO gate_events (id, time, ticket_id, user_id, station_id, direction, result, reason)
       VALUES ($1, $2, $3, $4, $5, 'enter', 'entered', NULL)`,
      [randomUUID(), now, ticketId, passengerId, FROM],
    )
    expect(await entriesAt(hour)).toBe(baseHour + 1)
    // The same event is invisible under a different hour, so the day slider can replay it.
    expect(await entriesAt(other)).toBe(baseOther)
  })

  it('lists train fill levels with sold and places', async () => {
    const cap = Number(((await jsonOf(await get('/api/settings', superadminCookie))).settings as Record<string, unknown>).ticketsPerTrain)
    const trainId = 'flow-fill-test-train'
    await insertTestTicket({
      id: randomUUID(), userId: passengerId, from: FROM, to: TO, amount: 15, status: 'valid',
      code: 'TFILL1', trainId, departsOffsetMs: -3600_000, arrivesOffsetMs: -1800_000,
    })
    await db.pool.query(
      `INSERT INTO train_places (train_id, sold) VALUES ($1, 99999) ON CONFLICT (train_id) DO UPDATE SET sold = 99999`,
      [trainId],
    )
    const trains = (await jsonOf(await get('/api/flow?hours=168'))).trains as Array<Record<string, unknown>>
    const row = trains.find((t) => t.trainId === trainId)
    expect(row).toBeDefined()
    expect(Number(row?.sold)).toBe(99999)
    expect(Number(row?.places)).toBe(cap)
    expect(row?.line).toBe('orange')
  })
})

describe('revenue', () => {
  it('refuses passengers', async () => {
    const res = await get('/api/revenue')
    expect(res.status).toBe(403)
    expect((await jsonOf(res)).error).toBe('Not allowed')
  })

  it('requires a sign-in', async () => {
    const res = await app.request('/api/revenue')
    expect(res.status).toBe(401)
  })

  it('shows totals, stations, trains and hours for operators', async () => {
    const settingsRes = await get('/api/settings', superadminCookie)
    const cap = ((await jsonOf(settingsRes)).settings as Record<string, unknown>).ticketsPerTrain

    const before = await jsonOf(await get('/api/revenue?hours=168', operatorCookie))
    const ticketId = randomUUID()
    await insertTestTicket({
      id: ticketId,
      userId: passengerId,
      from: FROM,
      to: TO,
      amount: 25,
      status: 'valid',
      code: 'TREVENUE1',
      trainId: 'orange-down-20260101-0600',
      departsOffsetMs: -3600_000,
      arrivesOffsetMs: -1800_000,
    })
    const after = await jsonOf(await get('/api/revenue?hours=168', operatorCookie))
    expect(Number(after.total)).toBe(Number(before.total) + 25)
    // `sold` is a ticket count, not a rupee sum: one more ticket was sold.
    expect(Number(after.sold)).toBe(Number(before.sold) + 1)
    expect(Number(after.refunded)).toBe(Number(before.refunded))

    const byStation = after.byStation as Array<Record<string, unknown>>
    const station = byStation.find((row) => row.id === FROM)
    expect(station).toBeDefined()
    expect(Number(station?.amount)).toBeGreaterThanOrEqual(25)
    expect(Number(station?.sold)).toBeGreaterThanOrEqual(1)

    const byTrain = after.byTrain as Array<Record<string, unknown>>
    const train = byTrain.find((row) => row.trainId === 'orange-down-20260101-0600')
    expect(train).toBeDefined()
    expect(train?.places).toBe(cap)
    expect(train?.departs).toBe('2026-01-01T06:00:00+05:30')

    const byHour = after.byHour as Array<Record<string, unknown>>
    expect(byHour.length).toBeGreaterThan(0)
    expect(typeof byHour[0].t).toBe('string')
    expect(typeof byHour[0].amount).toBe('number')
  })

  it('rejects an invalid hours parameter', async () => {
    const res = await get('/api/revenue?hours=0', operatorCookie)
    expect(res.status).toBe(400)
  })
})

describe('market', () => {
  it('shows the latest trades and the fare history of the day', async () => {
    const ticketId = randomUUID()
    await insertTestTicket({
      id: ticketId, userId: passengerId, from: FROM, to: TO, amount: 18, status: 'valid',
      code: 'TMARKET1', trainId: 'market-test-train', departsOffsetMs: -3600_000, arrivesOffsetMs: -1800_000,
    })
    const res = await get('/api/market')
    expect(res.status).toBe(200)
    const body = await jsonOf(res)

    const trades = body.trades as Array<Record<string, unknown>>
    const trade = trades.find((t) => t.from === FROM && t.to === TO && Number(t.amount) === 18)
    expect(trade).toBeDefined()
    expect(typeof trade?.at).toBe('string')

    const history = body.history as Array<Record<string, unknown>>
    expect(history.length).toBeGreaterThan(0)
    for (const row of history) {
      expect(typeof row.hour).toBe('number')
      expect(Number(row.trades)).toBeGreaterThanOrEqual(1)
      expect(Number(row.avg)).toBeGreaterThan(0)
    }
  })

  it('requires a sign-in', async () => {
    expect((await app.request('/api/market')).status).toBe(401)
  })
})