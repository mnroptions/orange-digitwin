import type { Hono } from 'hono'
import { createApp } from '../app'
import type { AppOptions } from '../app'
import type { AppEnv } from '../http/env'
import type { TestDatabase } from './db'

/** The app under test: the real app, a test pool, insecure cookies, no proxy trust. */
export function createTestApp(db: TestDatabase, overrides: Partial<AppOptions> = {}): Hono<AppEnv> {
  return createApp({ pool: db.pool, cookieSecure: false, trustProxy: false, ...overrides })
}

/** Signs in and returns the raw session cookie (`session=<id>`), or null on failure. */
export async function signIn(app: Hono<AppEnv>, username: string, password: string): Promise<string | null> {
  const res = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  if (res.status !== 200) return null
  const setCookie = res.headers.get('set-cookie')
  return setCookie === null ? null : setCookie.split(';')[0]
}

/** Reads a JSON response body as an untyped object. */
export async function jsonOf(res: Response): Promise<Record<string, unknown>> {
  return (await res.json()) as Record<string, unknown>
}