import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Hono } from 'hono'
import type { AppEnv } from '../http/env'
import { createTestDatabase, dropTestDatabase, type TestDatabase } from '../test/db'
import { createTestApp, jsonOf, signIn } from '../test/helpers'

const TAG = 'authtest'

let db: TestDatabase
let app: Hono<AppEnv>

beforeAll(async () => {
  db = await createTestDatabase(TAG)
  app = createTestApp(db)
}, 60_000)

afterAll(async () => {
  await dropTestDatabase(db, TAG)
}, 30_000)

async function post(path: string, body: unknown, cookie?: string | null): Promise<Response> {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (cookie !== null && cookie !== undefined) headers.cookie = cookie
  return app.request(path, { method: 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body) })
}

describe('sign in, sessions and roles', () => {
  it('signs in a demo account and returns the user', async () => {
    const res = await post('/api/auth/login', { username: 'demouser', password: 'demouser' })
    expect(res.status).toBe(200)
    const body = await jsonOf(res)
    expect(body.user).toEqual({ username: 'demouser', role: 'passenger' })

    const setCookie = res.headers.get('set-cookie') ?? ''
    expect(setCookie).toContain('session=')
    expect(setCookie).toContain('HttpOnly')
    expect(setCookie).toContain('SameSite=Strict')
    expect(setCookie).toContain('Max-Age=604800')
    expect(setCookie).not.toContain('Secure')
  })

  it('rejects a wrong password and an unknown username with 401', async () => {
    const wrong = await post('/api/auth/login', { username: 'demouser', password: 'nope' })
    expect(wrong.status).toBe(401)
    expect((await jsonOf(wrong)).error).toBe('Wrong username or password')

    const unknown = await post('/api/auth/login', { username: 'nosuchuser', password: 'x' })
    expect(unknown.status).toBe(401)
  })

  it('rejects a missing or malformed sign-in body with 400', async () => {
    const missing = await post('/api/auth/login', { username: 'demouser' })
    expect(missing.status).toBe(400)
    expect((await jsonOf(missing)).error).toBe('Invalid request body')

    const bad = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{not json',
    })
    expect(bad.status).toBe(400)
    expect((await jsonOf(bad)).error).toBe('Invalid JSON body')
  })

  it('refers every other endpoint to the session and answers /auth/me', async () => {
    const anonymous = await app.request('/api/stations')
    expect(anonymous.status).toBe(401)
    expect((await jsonOf(anonymous)).error).toBe('Sign in required')

    const cookie = await signIn(app, 'demoadmin', 'demoadmin')
    expect(cookie).not.toBeNull()

    const me = await app.request('/api/auth/me', { headers: { cookie: cookie ?? '' } })
    expect(me.status).toBe(200)
    expect((await jsonOf(me)).user).toEqual({ username: 'demoadmin', role: 'operator' })
  })

  it('signs out: 204, then the session no longer works', async () => {
    const cookie = await signIn(app, 'superadmin', 'superadmin')
    expect(cookie).not.toBeNull()

    const out = await app.request('/api/auth/logout', { method: 'POST', headers: { cookie: cookie ?? '' } })
    expect(out.status).toBe(204)
    expect(out.headers.get('set-cookie') ?? '').toContain('Max-Age=0')

    const me = await app.request('/api/auth/me', { headers: { cookie: cookie ?? '' } })
    expect(me.status).toBe(401)
  })

  it('blocks a name after ten wrong sign-ins from one address, and only that name', async () => {
    for (let i = 0; i < 10; i++) {
      const res = await post('/api/auth/login', { username: 'ratelimited', password: 'wrong' })
      expect(res.status).toBe(401)
    }
    const blocked = await post('/api/auth/login', { username: 'ratelimited', password: 'wrong' })
    expect(blocked.status).toBe(429)
    expect((await jsonOf(blocked)).error).toBe('Too many failed sign-ins, try again later')

    // Another name from the same address is not blocked; the correct password also works.
    const other = await post('/api/auth/login', { username: 'anothername', password: 'wrong' })
    expect(other.status).toBe(401)
    const ok = await post('/api/auth/login', { username: 'demouser', password: 'demouser' })
    expect(ok.status).toBe(200)
  })

  it('clears the failure count after a successful sign-in', async () => {
    // Nine failures for superadmin, then a success: the counter resets, so the
    // next single failure is a 401 again and not a 429.
    for (let i = 0; i < 9; i++) {
      const res = await post('/api/auth/login', { username: 'superadmin', password: 'wrong' })
      expect(res.status).toBe(401)
    }
    const good = await post('/api/auth/login', { username: 'superadmin', password: 'superadmin' })
    expect(good.status).toBe(200)
    const after = await post('/api/auth/login', { username: 'superadmin', password: 'wrong' })
    expect(after.status).toBe(401)
  })
})