import { randomUUID } from 'node:crypto'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import type { Context } from 'hono'
import type { Role } from '@twin/shared'
import type { Queryable } from '../db/client'
import { HttpError } from '../http/errors'
import type { AppEnv, SessionUser } from '../http/env'

/** Name of the session cookie. */
export const SESSION_COOKIE = 'session'

/** Name of the sign-in marker cookie: readable by script (not HttpOnly), so the
 *  web app knows whether a session might exist before it asks /api/auth/me.
 *  Without it, the very first page load of a signed-out browser logs a 401 in
 *  the console — an error that is expected, but still noise. */
export const AUTH_MARK_COOKIE = 'auth_mark'

/** Sessions live for one week. */
export const SESSION_TTL_SECONDS = 7 * 24 * 3600

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** True for a canonical UUID string. */
export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value)
}

/** The session id cookie of a request, if any. */
export function readSessionId(c: Context<AppEnv>): string | undefined {
  return getCookie(c, SESSION_COOKIE)
}

/** Loads the user behind a session id; null when missing or expired. */
export async function findUserBySession(pool: Queryable, sessionId: string): Promise<SessionUser | null> {
  if (!isUuid(sessionId)) return null
  const res = await pool.query<{ id: string; username: string; role: Role; demo: boolean }>(
    `SELECT u.id, u.username, u.role, u.demo
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.id = $1 AND s.expires_at > now()`,
    [sessionId],
  )
  const row = res.rows[0]
  if (row === undefined) return null
  return { id: row.id, username: row.username, role: row.role, demo: row.demo }
}

/** Creates a session row and returns its id and expiry. */
export async function createSession(
  pool: Queryable,
  userId: string,
  ip: string,
  userAgent: string | null,
): Promise<{ id: string; expiresAt: Date }> {
  const id = randomUUID()
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000)
  await pool.query(
    `INSERT INTO sessions (id, user_id, created_at, expires_at, ip, user_agent)
     VALUES ($1, $2, now(), $3, $4, $5)`,
    [id, userId, expiresAt, ip, userAgent],
  )
  return { id, expiresAt }
}

/** Deletes a session row; unknown ids are ignored. */
export async function destroySession(pool: Queryable, sessionId: string): Promise<void> {
  if (!isUuid(sessionId)) return
  await pool.query(`DELETE FROM sessions WHERE id = $1`, [sessionId])
}

/** Sets the session cookie: HttpOnly, SameSite=Strict, Secure unless COOKIE_SECURE=false. */
export function setSessionCookie(c: Context<AppEnv>, sessionId: string, cookieSecure: boolean): void {
  setCookie(c, SESSION_COOKIE, sessionId, {
    httpOnly: true,
    path: '/',
    sameSite: 'Strict',
    secure: cookieSecure,
    maxAge: SESSION_TTL_SECONDS,
  })
}

/** Clears the session cookie. */
export function clearSessionCookie(c: Context<AppEnv>): void {
  deleteCookie(c, SESSION_COOKIE, { path: '/' })
}

/** Sets the sign-in marker next to the session cookie on a successful login. */
export function setAuthMarkCookie(c: Context<AppEnv>, cookieSecure: boolean): void {
  setCookie(c, AUTH_MARK_COOKIE, '1', {
    path: '/',
    sameSite: 'Strict',
    secure: cookieSecure,
    maxAge: SESSION_TTL_SECONDS,
  })
}

/** Clears the sign-in marker on logout. */
export function clearAuthMarkCookie(c: Context<AppEnv>): void {
  deleteCookie(c, AUTH_MARK_COOKIE, { path: '/' })
}

/** Paths that do not need a session: the health check and the sign-in itself. */
const PUBLIC_PATHS = new Set(['/api/health', '/api/auth/login'])

/**
 * Middleware: every /api request except the public ones needs a valid session.
 * Sets `user` on the context; 401 otherwise.
 */
export function sessionGate(pool: Queryable) {
  return async (c: Context<AppEnv>, next: () => Promise<void>): Promise<void> => {
    if (PUBLIC_PATHS.has(c.req.path)) {
      await next()
      return
    }
    const sessionId = readSessionId(c)
    const user = sessionId !== undefined ? await findUserBySession(pool, sessionId) : null
    if (user === null) throw new HttpError(401, 'Sign in required')
    c.set('user', user)
    await next()
  }
}

/** Middleware: requires one of the given roles; use after the session gate. */
export function requireRole(...roles: Role[]) {
  return async (c: Context<AppEnv>, next: () => Promise<void>): Promise<void> => {
    const user = c.get('user')
    if (!roles.includes(user.role)) throw new HttpError(403, 'Not allowed')
    await next()
  }
}