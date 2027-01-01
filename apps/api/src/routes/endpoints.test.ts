import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Hono } from 'hono'
import { getSites, getStations } from '@twin/shared'
import type { AppEnv } from '../http/env'
import { createTestDatabase, dropTestDatabase, type TestDatabase } from '../test/db'
import { createTestApp, jsonOf, signIn } from '../test/helpers'

const TAG = 'endpointtest'

let db: TestDatabase
let app: Hono<AppEnv>
let operatorCookie: string

const station = getStations()[0]
const site = getSites()[0]

beforeAll(async () => {
  db = await createTestDatabase(TAG)
  app = createTestApp(db)
  operatorCookie = (await signIn(app, 'demoadmin', 'demoadmin')) ?? ''
}, 60_000)

afterAll(async () => {
  await dropTestDatabase(db, TAG)
}, 30_000)

async function get(path: string, cookie: string = operatorCookie): Promise<Response> {
  return app.request(path, { headers: { cookie } })
}

async function patch(path: string, body: unknown, cookie: string): Promise<Response> {
  return app.request(path, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  })
}

describe('read-only data endpoints', () => {
  it('lists stations with the newest readings', async () => {
    await db.pool.query(
      `INSERT INTO latest_readings (source_id, metric, value, time) VALUES ($1, 'passengers', 777, now()), ($1, 'power_kw', 321, now())
       ON CONFLICT (source_id, metric) DO UPDATE SET value = EXCLUDED.value`,
      [station.id],
    )
    const res = await get('/api/stations')
    expect(res.status).toBe(200)
    const body = await jsonOf(res)
    const stations = body.stations as Array<Record<string, unknown>>
    expect(stations.length).toBe(getStations().length)
    const one = stations.find((s) => s.id === station.id)
    expect(one).toBeDefined()
    expect(one?.name).toBe(station.name)
    expect(one?.nameMr).toBe(station.nameMr)
    expect(one?.passengers).toBe(777)
    expect(one?.power_kw).toBe(321)
    const other = stations.find((s) => s.id !== station.id)
    expect(other?.passengers).toBeNull()
  })

  it('answers a single station with its departures, and 404 for unknown ids', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      // 12:00 India time on 2026-06-15, so the test does not depend on the hour
      // it runs: after the last departure of the day the list would be empty.
      vi.setSystemTime(new Date('2026-06-15T06:30:00Z'))
      const res = await get(`/api/stations/${station.id}`)
      expect(res.status).toBe(200)
      const body = await jsonOf(res)
      expect(body.station).toMatchObject({ id: station.id, name: station.name })
      const departures = body.departures as Array<Record<string, unknown>>
      expect(departures.length).toBeGreaterThan(0)
      expect(departures[0]).toHaveProperty('line')
      expect(departures[0]).toHaveProperty('towards')
      expect(departures[0]).toHaveProperty('time')

      const missing = await get('/api/stations/no-such-station')
      expect(missing.status).toBe(404)
      expect((await jsonOf(missing)).error).toBe('Station not found')
    } finally {
      vi.useRealTimers()
    }
  })

  it('lists sites with the newest readings', async () => {
    await db.pool.query(
      `INSERT INTO latest_readings (source_id, metric, value, time) VALUES ($1, 'pm25', 55, now()), ($1, 'traffic', 42, now())
       ON CONFLICT (source_id, metric) DO UPDATE SET value = EXCLUDED.value`,
      [site.id],
    )
    const res = await get('/api/sites')
    expect(res.status).toBe(200)
    const body = await jsonOf(res)
    const sites = body.sites as Array<Record<string, unknown>>
    const one = sites.find((s) => s.id === site.id)
    expect(one).toBeDefined()
    expect(one?.pm25).toBe(55)
    expect(one?.traffic).toBe(42)
  })

  it('answers trains at the current time and at a given time', async () => {
    const now = await get('/api/trains')
    expect(now.status).toBe(200)
    const nowBody = await jsonOf(now)
    expect(typeof nowBody.at).toBe('string')
    expect(Array.isArray(nowBody.trains)).toBe(true)

    // A fixed time inside the service window (06:00–22:00 IST, 10-minute headway).
    const fixed = await get('/api/trains?at=2026-12-30T10:00:00%2B05:30')
    expect(fixed.status).toBe(200)
    const fixedBody = await jsonOf(fixed)
    expect(fixedBody.at).toContain('2026-12-30')
    expect((fixedBody.trains as unknown[]).length).toBeGreaterThan(0)

    const bad = await get('/api/trains?at=not-a-date')
    expect(bad.status).toBe(400)
    expect((await jsonOf(bad)).error).toBe('Invalid at')
  })
})

describe('readings endpoint', () => {
  beforeAll(async () => {
    const start = Date.now() - 6 * 3600 * 1000
    await db.pool.query(
      `INSERT INTO readings (time, source_id, metric, value)
       SELECT to_timestamp($1) + (interval '1 minute') * n, $2, 'passengers', 100 + (n % 50)
       FROM generate_series(0, 359) AS n`,
      [start / 1000, station.id],
    )
  })

  it('returns raw points in rising time', async () => {
    const to = new Date().toISOString()
    const from = new Date(Date.now() - 24 * 3600 * 1000).toISOString()
    const res = await get(`/api/readings?source=${station.id}&metric=passengers&bucket=raw&from=${from}&to=${to}`)
    expect(res.status).toBe(200)
    const body = await jsonOf(res)
    const points = body.points as Array<{ t: string; v: number }>
    expect(points.length).toBe(360)
    for (let i = 1; i < points.length; i++) {
      expect(points[i].t > points[i - 1].t).toBe(true)
    }
  })

  it('returns hourly buckets', async () => {
    const res = await get(`/api/readings?source=${station.id}&metric=passengers&bucket=hour`)
    expect(res.status).toBe(200)
    const points = (await jsonOf(res)).points as Array<{ t: string; v: number }>
    expect(points.length).toBeGreaterThan(0)
    // Six hours of data: at least five or six hourly buckets.
    expect(points.length).toBeGreaterThanOrEqual(5)
  })

  it('caps raw answers at 5,000 points', async () => {
    const other = getStations()[1]
    await db.pool.query(
      `INSERT INTO readings (time, source_id, metric, value)
       SELECT to_timestamp($1) + (interval '2 seconds') * n, $2, 'passengers', n % 997
       FROM generate_series(0, 5999) AS n`,
      [(Date.now() - 3 * 3600 * 1000) / 1000, other.id],
    )
    const from = new Date(Date.now() - 24 * 3600 * 1000).toISOString()
    const to = new Date(Date.now() + 3600 * 1000).toISOString()
    const res = await get(`/api/readings?source=${other.id}&metric=passengers&bucket=raw&from=${from}&to=${to}`)
    expect(res.status).toBe(200)
    const points = (await jsonOf(res)).points as Array<{ t: string; v: number }>
    expect(points.length).toBeLessThanOrEqual(5000)
    expect(points.length).toBeGreaterThan(0)
    for (let i = 1; i < points.length; i++) {
      expect(points[i].t > points[i - 1].t).toBe(true)
    }
  })

  it('validates source, metric and window', async () => {
    const unknownSource = await get('/api/readings?source=nope&metric=passengers')
    expect(unknownSource.status).toBe(400)
    expect((await jsonOf(unknownSource)).error).toBe('Unknown source')

    const wrongMetric = await get(`/api/readings?source=${station.id}&metric=pm25`)
    expect(wrongMetric.status).toBe(400)
    expect((await jsonOf(wrongMetric)).error).toBe('Metric does not belong to this source')

    const badMetric = await get(`/api/readings?source=${station.id}&metric=sky`)
    expect(badMetric.status).toBe(400)

    const reversed = await get(
      `/api/readings?source=${station.id}&metric=passengers&from=2026-12-30T10:00:00Z&to=2026-12-29T10:00:00Z`,
    )
    expect(reversed.status).toBe(400)
    expect((await jsonOf(reversed)).error).toBe('from must be before to')

    const badDate = await get(`/api/readings?source=${station.id}&metric=passengers&from=garbage&to=2026-12-30T10:00:00Z`)
    expect(badDate.status).toBe(400)
    expect((await jsonOf(badDate)).error).toBe('Invalid from')
  })
})

describe('alerts endpoint', () => {
  const alertId = '11111111-1111-4111-8111-111111111111'
  const otherId = '22222222-2222-4222-8222-222222222222'
  let passengerCookie: string

  beforeAll(async () => {
    passengerCookie = (await signIn(app, 'demouser', 'demouser')) ?? ''
    await db.pool.query(
      `INSERT INTO alerts (id, source_id, metric, value, threshold, status, created_at) VALUES
        ($1, $3, 'passengers', 990, 950, 'open', now() - interval '2 hours'),
        ($2, $4, 'pm25', 120, 85, 'acknowledged', now() - interval '1 hour')`,
      [alertId, otherId, station.id, site.id],
    )
  })

  it('lists alerts newest first with source names', async () => {
    const res = await get('/api/alerts')
    expect(res.status).toBe(200)
    const alerts = (await jsonOf(res)).alerts as Array<Record<string, unknown>>
    expect(alerts).toHaveLength(2)
    // Newest first: the acknowledged one (1 hour ago) is before the open one (2 hours ago)?
    // 2 hours ago < 1 hour ago, so the 1-hour-old acknowledged alert is newer.
    expect(alerts[0].id).toBe(otherId)
    expect(alerts[0].sourceName).toBe(site.name)
    expect(alerts[1].id).toBe(alertId)
    expect(alerts[1].sourceName).toBe(station.name)
    expect(alerts[1].limit).toBe(950)
    expect(alerts[1].acknowledgedBy).toBeNull()
  })

  it('filters alerts by status', async () => {
    const open = await get('/api/alerts?status=open')
    const openAlerts = (await jsonOf(open)).alerts as Array<Record<string, unknown>>
    expect(openAlerts).toHaveLength(1)
    expect(openAlerts[0].id).toBe(alertId)

    const acked = await get('/api/alerts?status=acknowledged')
    const ackedAlerts = (await jsonOf(acked)).alerts as Array<Record<string, unknown>>
    expect(ackedAlerts).toHaveLength(1)
    expect(ackedAlerts[0].id).toBe(otherId)
    expect(ackedAlerts[0].acknowledgedBy).toBeNull()

    const bad = await get('/api/alerts?status=bogus')
    expect(bad.status).toBe(400)
  })

  it('refuses acknowledging for passengers with 403', async () => {
    const res = await app.request(`/api/alerts/${alertId}/ack`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: passengerCookie },
      body: JSON.stringify({}),
    })
    expect(res.status).toBe(403)
    expect((await jsonOf(res)).error).toBe('Not allowed')
  })

  it('acknowledges for operators: 200, then 409, then 404 for unknown', async () => {
    const first = await app.request(`/api/alerts/${alertId}/ack`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: operatorCookie },
      body: JSON.stringify({ note: 'checked' }),
    })
    expect(first.status).toBe(200)
    const alert = (await jsonOf(first)).alert as Record<string, unknown>
    expect(alert.id).toBe(alertId)
    expect(alert.note).toBe('checked')
    expect(alert.acknowledgedBy).toBe('demoadmin')
    expect(alert.acknowledgedAt).toBeTruthy()

    const again = await app.request(`/api/alerts/${alertId}/ack`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: operatorCookie },
      body: JSON.stringify({}),
    })
    expect(again.status).toBe(409)
    expect((await jsonOf(again)).error).toBe('Alert already acknowledged')

    const missing = await app.request('/api/alerts/33333333-3333-4333-8333-333333333333/ack', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: operatorCookie },
      body: JSON.stringify({ note: 'cleared' }),
    })
    expect(missing.status).toBe(404)
    expect((await jsonOf(missing)).error).toBe('Alert not found')

    const badNote = await app.request(`/api/alerts/${otherId}/ack`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: operatorCookie },
      body: JSON.stringify({ note: 'whatever' }),
    })
    expect(badNote.status).toBe(400)

    const badId = await app.request('/api/alerts/not-a-uuid/ack', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: operatorCookie },
      body: JSON.stringify({}),
    })
    expect(badId.status).toBe(400)
    expect((await jsonOf(badId)).error).toBe('Invalid alert id')
  })
})

describe('settings endpoint', () => {
  it('reads the settings for signed-in users', async () => {
    const res = await get('/api/settings')
    expect(res.status).toBe(200)
    const body = await jsonOf(res)
    expect(body.settings).toMatchObject({
      passengersHigh: 950,
      powerHigh: 420,
      pm25High: 85,
      trafficHigh: 80,
      ticketsPerTrain: 150,
    })
  })

  it('refuses changes from passengers and wrong values', async () => {
    const passenger = await signIn(app, 'demouser', 'demouser')
    const forbidden = await patch('/api/settings', { passengersHigh: 1000 }, passenger ?? '')
    expect(forbidden.status).toBe(403)

    const bad = await patch('/api/settings', { passengersHigh: -5 }, operatorCookie)
    expect(bad.status).toBe(400)

    const empty = await patch('/api/settings', {}, operatorCookie)
    expect(empty.status).toBe(400)
    expect((await jsonOf(empty)).error).toBe('No fields to change')
  })

  it('updates the limits for operators and superadmins', async () => {
    const res = await patch('/api/settings', { passengersHigh: 1200, trafficHigh: 90.5 }, operatorCookie)
    expect(res.status).toBe(200)
    const body = await jsonOf(res)
    expect(body.settings).toMatchObject({ passengersHigh: 1200, trafficHigh: 90.5, powerHigh: 420 })

    const superadmin = await signIn(app, 'superadmin', 'superadmin')
    const res2 = await patch('/api/settings', { ticketsPerTrain: 200 }, superadmin ?? '')
    expect(res2.status).toBe(200)
    expect((await jsonOf(res2)).settings).toMatchObject({ ticketsPerTrain: 200 })

    const reread = await get('/api/settings')
    expect((await jsonOf(reread)).settings).toMatchObject({ passengersHigh: 1200, ticketsPerTrain: 200 })
  })
})

describe('stats and events endpoints', () => {
  const ticketA = '33333333-3333-4333-8333-333333333331'
  const ticketB = '33333333-3333-4333-8333-333333333332'
  const ticketC = '33333333-3333-4333-8333-333333333333'
  const ticketD = '33333333-3333-4333-8333-333333333334'
  const eventTicket = '33333333-3333-4333-8333-333333333340'

  it('summarises the India day and returns hourly series', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      // Pinned to 12:00 India time on 2026-06-15 so the India-day boundary
      // never depends on when the test runs.
      vi.setSystemTime(new Date('2026-06-15T06:30:00Z'))
      await db.pool.query(
        `INSERT INTO tickets (id, user_id, from_station, to_station, amount, status, code, bought_at) VALUES
           ($1, NULL, $5, $5, 40, 'valid', 'TA', '2026-06-15T06:00:00Z'),
           ($2, NULL, $5, $5, 60, 'valid', 'TB', '2026-06-15T06:20:00Z'),
           ($3, NULL, $5, $5, 25, 'refunded', 'TC', '2026-06-15T04:30:00Z'),
           ($4, NULL, $5, $5, 99, 'valid', 'TD', '2026-06-14T17:00:00Z')`,
        [ticketA, ticketB, ticketC, ticketD, station.id],
      )
      const res = await get('/api/stats')
      expect(res.status).toBe(200)
      const body = await jsonOf(res)
      // Only the two valid tickets of the India day count; the refunded one
      // counts as refunded and the previous evening's sale does not count at all.
      expect(body.today).toEqual({ sold: 2, amount: 100, refunded: 1 })
      const series = body.series as Record<string, Array<{ t: string; v: number }>>
      expect(series.passengers.length).toBeGreaterThan(0)
      expect(series.alerts.length).toBeGreaterThan(0)
      expect(series.tickets.reduce((sum, point) => sum + point.v, 0)).toBe(2)
      expect(series.pm25).toEqual([])
      expect(series.power).toEqual([])
      for (const points of Object.values(series)) {
        for (const point of points) {
          expect(typeof point.t).toBe('string')
          expect(typeof point.v).toBe('number')
        }
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it('merges gate passages, ticket sales and alerts newest first', async () => {
    await db.pool.query(
      `INSERT INTO tickets (id, user_id, from_station, to_station, amount, status, code, bought_at)
       VALUES ($1, NULL, $2, $2, 40, 'valid', 'TE', now() - interval '3 minutes')`,
      [eventTicket, station.id],
    )
    await db.pool.query(
      `INSERT INTO gate_events (id, time, ticket_id, station_id, direction, result, reason) VALUES
        ('33333333-3333-4333-8333-333333333341', now() - interval '5 minutes', $1, $2, 'enter', 'entered', NULL),
        ('33333333-3333-4333-8333-333333333342', now() - interval '2 minutes', $1, $2, 'exit', 'exited', NULL),
        ('33333333-3333-4333-8333-333333333343', now() - interval '1 minute', $1, $2, 'enter', 'refused', 'bad card')`,
      [eventTicket, station.id],
    )
    await db.pool.query(
      `INSERT INTO alerts (id, source_id, metric, value, threshold, created_at)
       VALUES ('33333333-3333-4333-8333-333333333344', $1, 'passengers', 900, 800, now() - interval '30 seconds')`,
      [station.id],
    )

    const res = await get('/api/events?limit=5')
    expect(res.status).toBe(200)
    const body = await jsonOf(res)
    const events = body.events as Array<Record<string, unknown>>
    expect(events.length).toBeGreaterThan(0)
    expect(events.length).toBeLessThanOrEqual(5)
    for (let i = 1; i < events.length; i++) {
      expect(String(events[i].at) <= String(events[i - 1].at)).toBe(true)
    }
    // Only entered and exited passages appear — never refused ones.
    const gates = events.filter((event) => event.kind === 'gate')
    expect(gates.length).toBe(2)
    expect(gates.some((event) => event.direction === 'exit' && event.stationName === station.name)).toBe(true)
    const sale = events.find((event) => event.kind === 'ticket' && event.amount === 40 && event.fromName === station.name && event.toName === station.name)
    expect(sale).toBeDefined()
    expect(events.some((event) => event.kind === 'alert' && event.stationName === station.name && event.metric === 'passengers')).toBe(true)

    const one = await get('/api/events?limit=1')
    expect(one.status).toBe(200)
    expect(((await jsonOf(one)).events as unknown[]).length).toBe(1)

    const zero = await get('/api/events?limit=0')
    expect(zero.status).toBe(400)
    expect((await jsonOf(zero)).error).toBe('Invalid query parameters')
    const text = await get('/api/events?limit=abc')
    expect(text.status).toBe(400)
  })
})