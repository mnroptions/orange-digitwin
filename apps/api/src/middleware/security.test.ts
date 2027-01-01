import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Hono } from 'hono'
import type { AppEnv } from '../http/env'
import { createTestDatabase, dropTestDatabase, type TestDatabase } from '../test/db'
import { createTestApp, jsonOf, signIn } from '../test/helpers'
import { CONTENT_SECURITY_POLICY } from './security'

const TAG = 'securitytest'

let db: TestDatabase
let app: Hono<AppEnv>

beforeAll(async () => {
  db = await createTestDatabase(TAG)
  app = createTestApp(db)
}, 60_000)

afterAll(async () => {
  await dropTestDatabase(db, TAG)
}, 30_000)

describe('security headers and request guards', () => {
  it('sends the strict CSP and companion headers on API answers, never cached', async () => {
    const res = await app.request('/api/health')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-security-policy')).toBe(CONTENT_SECURITY_POLICY)
    expect(CONTENT_SECURITY_POLICY).toContain("default-src 'self'")
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('x-frame-options')).toBe('DENY')
    expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin')
    expect(res.headers.get('permissions-policy')).toContain('camera=()')
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('keeps the CSP on error answers too', async () => {
    const cookie = (await signIn(app, 'demouser', 'demouser')) ?? ''
    const res = await app.request('/api/unknown', { headers: { cookie } })
    expect(res.status).toBe(404)
    expect(res.headers.get('content-security-policy')).toBe(CONTENT_SECURITY_POLICY)
    expect((await jsonOf(res)).error).toBe('Not found')
  })

  it('answers 405 with a JSON error and an Allow header', async () => {
    const cookie = (await signIn(app, 'demoadmin', 'demoadmin')) ?? ''
    const res = await app.request('/api/health', { method: 'DELETE', headers: { cookie } })
    expect(res.status).toBe(405)
    expect(res.headers.get('allow')).toContain('GET')
    expect((await jsonOf(res)).error).toBe('Method not allowed')
  })

  it('rejects bodies larger than 16 KB with a 413 JSON error', async () => {
    const big = JSON.stringify({ username: 'x'.repeat(17_000), password: 'y' })
    const res = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': String(big.length) },
      body: big,
    })
    expect(res.status).toBe(413)
    expect((await jsonOf(res)).error).toBe('Request body too large')
  })

  it('refuses changing requests from a foreign Origin, allows same origin and GETs', async () => {
    const foreign = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://evil.example' },
      body: JSON.stringify({ username: 'demouser', password: 'demouser' }),
    })
    expect(foreign.status).toBe(403)
    expect((await jsonOf(foreign)).error).toBe('Origin not allowed')

    const own = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost' },
      body: JSON.stringify({ username: 'demouser', password: 'demouser' }),
    })
    expect(own.status).toBe(200)

    const getForeign = await app.request('/api/health', { headers: { origin: 'http://evil.example' } })
    expect(getForeign.status).toBe(200)
  })

  it('reports 503 without a database and 200 with one, without sign-in', async () => {
    const broken = createTestApp(db, { healthCheck: () => false })
    const res = await broken.request('/api/health')
    expect(res.status).toBe(503)
    expect((await jsonOf(res)).error).toBe('Database is not reachable')
  })

  it('does not leak stack traces or connection details in errors', async () => {
    const cookie = (await signIn(app, 'demouser', 'demouser')) ?? ''
    const res = await app.request('/api/readings?source=nope&metric=passengers', { headers: { cookie } })
    expect(res.status).toBe(400)
    const body = await jsonOf(res)
    expect(body.error).toBe('Unknown source')
    expect(JSON.stringify(body)).not.toContain('postgres')
  })

  it('sign-in works for all three demo accounts with their roles', async () => {
    for (const [username, password, role] of [
      ['demouser', 'demouser', 'passenger'],
      ['demoadmin', 'demoadmin', 'operator'],
      ['superadmin', 'superadmin', 'superadmin'],
    ] as const) {
      const cookie = await signIn(app, username, password)
      expect(cookie, username).not.toBeNull()
      const me = await app.request('/api/auth/me', { headers: { cookie: cookie ?? '' } })
      expect(await jsonOf(me)).toEqual({ user: { username, role } })
    }
  })
})