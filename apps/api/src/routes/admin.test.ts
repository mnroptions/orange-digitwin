import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Hono } from 'hono'
import type { AppEnv } from '../http/env'
import { createTestDatabase, dropTestDatabase, type TestDatabase } from '../test/db'
import { createTestApp, jsonOf, signIn } from '../test/helpers'

const TAG = 'admintest'

let db: TestDatabase
let app: Hono<AppEnv>
let superCookie: string
let operatorCookie: string
let resetCalls = 0

beforeAll(async () => {
  db = await createTestDatabase(TAG)
  app = createTestApp(db, {
    resetRunner: async () => {
      resetCalls += 1
    },
  })
  superCookie = (await signIn(app, 'superadmin', 'superadmin')) ?? ''
  operatorCookie = (await signIn(app, 'demoadmin', 'demoadmin')) ?? ''
}, 60_000)

afterAll(async () => {
  await dropTestDatabase(db, TAG)
}, 30_000)

async function get(path: string, cookie: string): Promise<Response> {
  return app.request(path, { headers: { cookie } })
}

async function post(path: string, body: unknown, cookie: string): Promise<Response> {
  return app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  })
}

async function del(path: string, cookie: string): Promise<Response> {
  return app.request(path, { method: 'DELETE', headers: { cookie } })
}

describe('admin endpoints', () => {
  it('refuses admin endpoints for everyone but the superadmin', async () => {
    const asOperator = await get('/api/admin/users', operatorCookie)
    expect(asOperator.status).toBe(403)
    expect((await jsonOf(asOperator)).error).toBe('Not allowed')

    const anonymous = await app.request('/api/admin/users')
    expect(anonymous.status).toBe(401)
  })

  it('lists the accounts', async () => {
    const res = await get('/api/admin/users', superCookie)
    expect(res.status).toBe(200)
    const users = (await jsonOf(res)).users as Array<Record<string, unknown>>
    expect(users).toHaveLength(3)
    expect(users.map((u) => u.username).sort()).toEqual(['demoadmin', 'demouser', 'superadmin'])
    expect(users.every((u) => u.demo === true)).toBe(true)
  })

  it('creates a guest account and returns its one-time password', async () => {
    const res = await post('/api/admin/users', { role: 'passenger' }, superCookie)
    expect(res.status).toBe(201)
    const body = await jsonOf(res)
    const user = body.user as Record<string, unknown>
    expect(user.username).toMatch(/^guest-\d{4}$/)
    expect(user.role).toBe('passenger')
    expect(user.demo).toBe(false)
    expect(typeof body.password).toBe('string')
    expect((body.password as string).length).toBe(16)

    // The returned password signs in.
    const cookie = await signIn(app, user.username as string, body.password as string)
    expect(cookie).not.toBeNull()

    const badRole = await post('/api/admin/users', { role: 'superadmin' }, superCookie)
    expect(badRole.status).toBe(400)
  })

  it('refuses to delete demo accounts and answers 404 for unknown ids', async () => {
    const users = (await jsonOf(await get('/api/admin/users', superCookie))).users as Array<Record<string, unknown>>
    const demo = users.find((u) => u.username === 'demoadmin')
    const demoRes = await del(`/api/admin/users/${demo?.id}`, superCookie)
    expect(demoRes.status).toBe(409)
    expect((await jsonOf(demoRes)).error).toBe('Demo accounts cannot be changed')

    const missing = await del('/api/admin/users/44444444-4444-4444-8444-444444444444', superCookie)
    expect(missing.status).toBe(404)

    const badId = await del('/api/admin/users/not-a-uuid', superCookie)
    expect(badId.status).toBe(400)
  })

  it('deletes a guest account', async () => {
    const created = await post('/api/admin/users', { role: 'operator' }, superCookie)
    const user = (await jsonOf(created)).user as Record<string, unknown>

    const delRes = await del(`/api/admin/users/${user.id}`, superCookie)
    expect(delRes.status).toBe(204)

    const users = (await jsonOf(await get('/api/admin/users', superCookie))).users as Array<Record<string, unknown>>
    expect(users.find((u) => u.id === user.id)).toBeUndefined()
  })

  it('stops creating guests after twenty', async () => {
    let created = 0
    for (let i = 0; i < 25; i++) {
      const res = await post('/api/admin/users', { role: 'passenger' }, superCookie)
      if (res.status === 201) {
        created += 1
      } else if (res.status === 409) {
        expect((await jsonOf(res)).error).toBe('Guest limit reached')
        break
      } else {
        throw new Error(`Unexpected status ${res.status}`)
      }
    }
    // An earlier test left one guest behind; this loop fills the remaining 19 slots.
    expect(created).toBe(19)
  })

  it('shows the audit trail, newest first', async () => {
    const res = await get('/api/admin/audit', superCookie)
    expect(res.status).toBe(200)
    const entries = (await jsonOf(res)).entries as Array<Record<string, unknown>>
    expect(entries.length).toBeGreaterThan(0)
    // Newest first.
    for (let i = 1; i < entries.length; i++) {
      expect(String(entries[i - 1].time) >= String(entries[i].time)).toBe(true)
    }
    const actions = entries.map((e) => e.action)
    expect(actions).toContain('login')
    expect(actions).toContain('user_create')
    expect(actions).toContain('user_delete')
  })

  // Runs last: the reset cooldown is module-level state shared by every test.
  it('runs the reset in the background and enforces the cooldown', async () => {
    const first = await post('/api/admin/reset', {}, superCookie)
    expect(first.status).toBe(202)
    expect(await jsonOf(first)).toEqual({ ok: true, status: 'started' })

    const second = await post('/api/admin/reset', {}, superCookie)
    expect(second.status).toBe(409)
    expect((await jsonOf(second)).error).toBe('Reset ran too recently')

    const asOperator = await post('/api/admin/reset', {}, operatorCookie)
    expect(asOperator.status).toBe(403)

    // The background runner finished.
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(resetCalls).toBe(1)

    const entries = (await jsonOf(await get('/api/admin/audit', superCookie))).entries as Array<Record<string, unknown>>
    expect(entries.map((e) => e.action)).toContain('reset')
  })
})