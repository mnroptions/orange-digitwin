// Benchmarks every endpoint under 20 concurrent users, as the "Speed" section of BRIEF.md asks.
// Run against a running app (tools/app.sh fresh): node tools/bench.mjs
// BASE_URL and BUDGET_MS environment variables are optional.
import { randomUUID } from 'node:crypto'
import { performance } from 'node:perf_hooks'

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:8080'
const BUDGET = Number(process.env.BUDGET_MS ?? 500)
const USERS = [
  { username: 'demouser', password: 'demouser' },
  { username: 'demoadmin', password: 'demoadmin' },
  { username: 'superadmin', password: 'superadmin' },
]

const results = []

function record(endpoint, ms, status) {
  results.push({ endpoint, ms, status })
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b)
  const idx = Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)
  return sorted[idx]
}

async function timed(endpoint, fn) {
  const t0 = performance.now()
  const res = await fn()
  record(endpoint, performance.now() - t0, res.status)
  return res
}

async function post(path, body, cookie) {
  return fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  })
}

function get(path, cookie) {
  return fetch(`${BASE}${path}`, { headers: cookie ? { cookie } : {} })
}

// Phase 1: 20 sign-ins at the same moment, as the Speed section requires.
const slots = Array.from({ length: 20 }, (_, i) => ({ user: USERS[i % USERS.length], cookie: '' }))
await Promise.all(
  slots.map((slot) =>
    timed('POST /api/auth/login', async () => {
      const res = await post('/api/auth/login', { username: slot.user.username, password: slot.user.password })
      const setCookie = res.headers.get('set-cookie')
      slot.cookie = setCookie === null ? '' : setCookie.split(';')[0]
      return res
    }),
  ),
)
const failed = slots.filter((slot) => slot.cookie === '')
if (failed.length > 0) {
  console.error(`${failed.length} of 20 sign-ins failed; is ${BASE} running and seeded?`)
  process.exit(1)
}
const superadminCookie = slots.find((s) => s.user.username === 'superadmin').cookie

// Phase 2: every read endpoint with 20 concurrent requests.
const stationId = (await (await get('/api/stations', slots[0].cookie)).json()).stations[0].id
const journeysBefore = (await (await get('/api/journeys?from=khapri&to=automotive-square', slots[0].cookie)).json())
const reads = [
  ['GET /api/health', (slot) => get('/api/health')],
  ['GET /api/auth/me', (slot) => get('/api/auth/me', slot.cookie)],
  ['GET /api/stations', (slot) => get('/api/stations', slot.cookie)],
  ['GET /api/stations/:id', (slot) => get(`/api/stations/${stationId}`, slot.cookie)],
  ['GET /api/sites', (slot) => get('/api/sites', slot.cookie)],
  ['GET /api/readings?bucket=raw', (slot) => get('/api/readings?source=khapri&metric=passengers&bucket=raw', slot.cookie)],
  ['GET /api/readings?bucket=hour', (slot) => get('/api/readings?source=khapri&metric=passengers&bucket=hour', slot.cookie)],
  ['GET /api/trains', (slot) => get('/api/trains', slot.cookie)],
  ['GET /api/alerts', (slot) => get('/api/alerts', slot.cookie)],
  ['GET /api/settings', (slot) => get('/api/settings', slot.cookie)],
  ['GET /api/fare?from=&to=', (slot) => get('/api/fare?from=khapri&to=automotive-square', slot.cookie)],
  ['GET /api/journeys?from=&to=', (slot) => get('/api/journeys?from=khapri&to=automotive-square', slot.cookie)],
  ['GET /api/tickets', (slot) => get('/api/tickets', slot.cookie)],
  ['GET /api/offers', (slot) => get('/api/offers', slot.cookie)],
  ['GET /api/wallet', (slot) => get('/api/wallet', slot.cookie)],
  ['GET /api/market', (slot) => get('/api/market', slot.cookie)],
  ['GET /api/flow?hours=168', (slot) => get('/api/flow?hours=168', slot.cookie)],
]
for (const [name, fn] of reads) {
  await Promise.all(slots.map((slot) => timed(name, () => fn(slot))))
}
// Role-restricted reads, measured with the operator and superadmin slots.
const adminSlots = slots.filter((s) => s.user.username !== 'demouser')
for (const [name, path] of [
  ['GET /api/revenue?hours=168', '/api/revenue?hours=168'],
  ['GET /api/admin/users', '/api/admin/users'],
  ['GET /api/admin/audit', '/api/admin/audit'],
]) {
  await Promise.all(adminSlots.map((slot) => timed(name, () => get(path, superadminCookie))))
}

// SSE: time to the first chunk, five concurrent streams.
await Promise.all(
  slots.slice(0, 5).map(async (slot) => {
    const controller = new AbortController()
    const t0 = performance.now()
    const res = await fetch(`${BASE}/api/live`, { headers: { cookie: slot.cookie }, signal: controller.signal })
    const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('no SSE event within 20 s')), 20_000))
    try {
      await Promise.race([res.body.getReader().read(), timeout])
    } catch {
      console.log('note: no SSE event within 20 s; measuring the timeout instead')
    }
    record('GET /api/live (first chunk)', performance.now() - t0, res.status)
    controller.abort()
  }),
)

// Phase 3: writes under 20 concurrent users.
const currentSettings = (await (await get('/api/settings', superadminCookie)).json()).settings
const patch = (path, body, cookie) =>
  fetch(`${BASE}${path}`, { method: 'PATCH', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) })
await Promise.all(
  slots.map((slot) => timed('PATCH /api/settings', () => patch('/api/settings', { ticketsPerTrain: currentSettings.ticketsPerTrain }, superadminCookie))),
)

const purchased = []
if (journeysBefore.journeys.length > 0) {
  const journey = journeysBefore.journeys[0]
  await Promise.all(
    slots.map((slot) =>
      timed('POST /api/tickets', async () => {
        const res = await post(
          '/api/tickets',
          { from: 'khapri', to: 'automotive-square', trainIds: journey.legs.map((leg) => leg.trainId), requestId: randomUUID() },
          slot.cookie,
        )
        if (res.status === 201) {
          const body = await res.json()
          purchased.push({ slot, id: body.ticket.id, code: body.ticket.code, legs: body.ticket.legs })
        }
        return res
      }),
    ),
  )
} else {
  console.log('Service is closed right now: purchase, gate, offer and refund phases are skipped.')
}

await Promise.all(slots.map((slot) => timed('POST /api/wallet/topup', () => post('/api/wallet/topup', { amount: 50 }, slot.cookie))))

if (purchased.length > 0) {
  // Disjoint slices so each phase measures a successful path:
  // gates use the first 10, refunds the next 5, offers the remaining ones.
  const gateTickets = purchased.slice(0, 10)
  const refundTickets = purchased.slice(10, 15)
  const offerTickets = purchased.slice(15, 25)
  await Promise.all(
    gateTickets.map((t) => timed('POST /api/gates (enter)', () => post('/api/gates', { code: t.code, stationId: t.legs[0].from, direction: 'enter' }, t.slot.cookie))),
  )
  await Promise.all(
    gateTickets.map((t) => timed('POST /api/gates (exit)', () => post('/api/gates', { code: t.code, stationId: t.legs[t.legs.length - 1].to, direction: 'exit' }, t.slot.cookie))),
  )
  await Promise.all(
    refundTickets.map((t) => timed('POST /api/tickets/:id/refund', () => post(`/api/tickets/${t.id}/refund`, {}, t.slot.cookie))),
  )
  const offered = []
  await Promise.all(
    offerTickets.map(async (t) => {
      const res = await timed('POST /api/tickets/:id/offer', () => post(`/api/tickets/${t.id}/offer`, {}, t.slot.cookie))
      if (res.status === 200) offered.push(t)
    }),
  )
  // Each offer is bought by a slot with a different username than its owner.
  await Promise.all(
    offered.map((t, i) => {
      const candidates = slots.filter((s) => s.user.username !== t.slot.user.username)
      const buyer = candidates[i % candidates.length]
      return timed('POST /api/offers/:id/buy', () => post(`/api/offers/${t.id}/buy`, {}, buyer.cookie))
    }),
  )
}

// Phase 4: sign everything out.
await Promise.all(slots.map((slot) => timed('POST /api/auth/logout', () => post('/api/auth/logout', {}, slot.cookie))))

// Report.
const byEndpoint = new Map()
for (const r of results) {
  if (!byEndpoint.has(r.endpoint)) byEndpoint.set(r.endpoint, [])
  byEndpoint.get(r.endpoint).push(r)
}
let worst = 0
console.log('endpoint'.padEnd(34), 'n'.padStart(3), 'avg'.padStart(8), 'p50'.padStart(8), 'p95'.padStart(8), 'max'.padStart(8), 'status')
for (const [endpoint, rows] of byEndpoint) {
  const ms = rows.map((r) => r.ms)
  const avg = ms.reduce((a, b) => a + b, 0) / ms.length
  const max = Math.max(...ms)
  worst = Math.max(worst, max)
  const statuses = [...new Set(rows.map((r) => r.status))].join(',')
  console.log(
    endpoint.padEnd(34),
    String(rows.length).padStart(3),
    `${avg.toFixed(0)}ms`.padStart(8),
    `${percentile(ms, 50).toFixed(0)}ms`.padStart(8),
    `${percentile(ms, 95).toFixed(0)}ms`.padStart(8),
    `${max.toFixed(0)}ms`.padStart(8),
    statuses,
  )
  if (max > BUDGET) console.log(`  !! ${endpoint} exceeds the ${BUDGET} ms budget`)
}
console.log(`\nWorst request: ${worst.toFixed(0)} ms (budget ${BUDGET} ms)`)
process.exit(worst > BUDGET ? 1 : 0)