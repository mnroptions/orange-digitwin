import type { Hono } from 'hono'
import type { Role } from '@twin/shared'
import { loginSchema } from '@twin/shared'
import type { Queryable } from '../db/client'
import { HttpError } from '../http/errors'
import { jsonBody, parseBody } from '../http/validate'
import { recordAudit } from '../http/audit'
import type { AppEnv } from '../http/env'
import { clientIp } from '../auth/clientIp'
import { verifyPassword } from '../auth/password'
import { LOGIN_FAILURE_LIMIT, clearFailures, recentFailureCount, recordFailure } from '../auth/loginLimit'
import { clearAuthMarkCookie, clearSessionCookie, createSession, destroySession, findUserBySession, readSessionId, setAuthMarkCookie, setSessionCookie } from '../auth/session'
import type { RouteDeps } from './deps'

interface UserRow {
  id: string
  username: string
  role: Role
  demo: boolean
  password_hash: string
}

async function findByUsername(pool: Queryable, username: string): Promise<UserRow | null> {
  const res = await pool.query<UserRow>(`SELECT id, username, role, demo, password_hash FROM users WHERE username = $1`, [username])
  return res.rows[0] ?? null
}

export function registerAuthRoutes(app: Hono<AppEnv>, deps: RouteDeps): void {
  const { pool, cookieSecure, trustProxy } = deps

  app.post('/api/auth/login', async (c) => {
    const body = await jsonBody(c)
    const parsed = parseBody(loginSchema, body)
    const ip = clientIp(c, trustProxy)

    const failures = await recentFailureCount(pool, parsed.username, ip)
    if (failures >= LOGIN_FAILURE_LIMIT) {
      throw new HttpError(429, 'Too many failed sign-ins, try again later')
    }

    const user = await findByUsername(pool, parsed.username)
    const ok = user !== null && (await verifyPassword(parsed.password, user.password_hash))
    if (user === null || !ok) {
      await recordFailure(pool, parsed.username, ip)
      throw new HttpError(401, 'Wrong username or password')
    }

    await clearFailures(pool, parsed.username, ip)
    const session = await createSession(pool, user.id, ip, c.req.header('user-agent') ?? null)
    setSessionCookie(c, session.id, cookieSecure)
    setAuthMarkCookie(c, cookieSecure)
    await recordAudit(pool, user.username, 'login', user.username)
    return c.json({ user: { username: user.username, role: user.role } })
  })

  app.post('/api/auth/logout', async (c) => {
    const sessionId = readSessionId(c)
    let username: string | null = null
    if (sessionId !== undefined) {
      const user = await findUserBySession(pool, sessionId)
      if (user !== null) username = user.username
      await destroySession(pool, sessionId)
    }
    clearSessionCookie(c)
    clearAuthMarkCookie(c)
    if (username !== null) await recordAudit(pool, username, 'logout', username)
    return c.body(null, 204)
  })

  app.get('/api/auth/me', (c) => {
    const user = c.get('user')
    return c.json({ user: { username: user.username, role: user.role } })
  })
}