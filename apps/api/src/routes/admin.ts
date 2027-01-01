import { randomInt, randomUUID } from 'node:crypto'
import type { Hono } from 'hono'
import type { Role } from '@twin/shared'
import { WALLET_START_BALANCE, adminUserCreateSchema } from '@twin/shared'
import { HttpError } from '../http/errors'
import { jsonBody, parseBody } from '../http/validate'
import { recordAudit } from '../http/audit'
import { hashPassword } from '../auth/password'
import { isUuid, requireRole } from '../auth/session'
import type { AppEnv } from '../http/env'
import type { RouteDeps } from './deps'

/** At most this many non-demo accounts may exist. */
export const MAX_GUESTS = 20

/** A reset may run at most once per this many minutes. */
export const RESET_COOLDOWN_MS = 10 * 60 * 1000

const PASSWORD_ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function randomGuestPassword(): string {
  let password = ''
  for (let i = 0; i < 16; i++) password += PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)]
  return password
}

let resetRunning = false
let lastResetAt = 0

export function registerAdminRoutes(app: Hono<AppEnv>, deps: RouteDeps): void {
  const { pool, resetRunner } = deps

  app.get('/api/admin/users', requireRole('superadmin'), async (c) => {
    const res = await pool.query<{ id: string; username: string; role: Role; demo: boolean }>(
      `SELECT id, username, role, demo FROM users ORDER BY created_at`,
    )
    return c.json({
      users: res.rows.map((row) => ({ id: row.id, username: row.username, role: row.role, demo: row.demo })),
    })
  })

  app.post('/api/admin/users', requireRole('superadmin'), async (c) => {
    const parsed = parseBody(adminUserCreateSchema, await jsonBody(c))

    const count = await pool.query<{ count: number }>(`SELECT count(*)::int AS count FROM users WHERE NOT demo`)
    if (count.rows[0].count >= MAX_GUESTS) throw new HttpError(409, 'Guest limit reached')

    let username = ''
    for (let attempt = 0; attempt < 100 && username === ''; attempt++) {
      const candidate = `guest-${randomInt(1000, 9999)}`
      const exists = await pool.query<{ id: string }>(`SELECT id FROM users WHERE username = $1`, [candidate])
      if (exists.rowCount === 0) username = candidate
    }
    if (username === '') throw new HttpError(500, 'Could not allocate a guest name')

    const password = randomGuestPassword()
    const id = randomUUID()
    const hash = await hashPassword(password)
    await pool.query(
      `INSERT INTO users (id, username, password_hash, role, demo) VALUES ($1, $2, $3, $4, false)`,
      [id, username, hash, parsed.role],
    )
    await pool.query(`INSERT INTO wallets (user_id, balance) VALUES ($1, $2)`, [id, WALLET_START_BALANCE])
    await pool.query(
      `INSERT INTO wallet_entries (user_id, time, amount, kind, ticket_id) VALUES ($1, now(), $2, 'seed', NULL)`,
      [id, WALLET_START_BALANCE],
    )
    await recordAudit(pool, c.get('user').username, 'user_create', username)
    return c.json({ user: { id, username, role: parsed.role, demo: false }, password }, 201)
  })

  app.delete('/api/admin/users/:id', requireRole('superadmin'), async (c) => {
    const id = c.req.param('id') ?? ''
    if (!isUuid(id)) throw new HttpError(400, 'Invalid user id')

    const res = await pool.query<{ id: string; username: string; demo: boolean }>(
      `SELECT id, username, demo FROM users WHERE id = $1`,
      [id],
    )
    const row = res.rows[0]
    if (row === undefined) throw new HttpError(404, 'User not found')
    if (row.demo) throw new HttpError(409, 'Demo accounts cannot be changed')

    // The alerts table references users without a cascade; release the reference first.
    await pool.query(`UPDATE alerts SET acknowledged_by = NULL WHERE acknowledged_by = $1`, [id])
    await pool.query(`DELETE FROM users WHERE id = $1`, [id])
    await recordAudit(pool, c.get('user').username, 'user_delete', row.username)
    return c.body(null, 204)
  })

  app.get('/api/admin/audit', requireRole('superadmin'), async (c) => {
    const res = await pool.query<{ time: Date; username: string; action: string; target: string | null }>(
      `SELECT time, username, action, target FROM audit_log ORDER BY time DESC LIMIT 200`,
    )
    return c.json({
      entries: res.rows.map((row) => ({
        time: row.time.toISOString(),
        username: row.username,
        action: row.action,
        target: row.target,
      })),
    })
  })

  app.post('/api/admin/reset', requireRole('superadmin'), async (c) => {
    const now = Date.now()
    const auditRes = await pool.query<{ time: Date }>(
      `SELECT time FROM audit_log WHERE action = 'reset' ORDER BY time DESC LIMIT 1`,
    )
    const lastAudit = auditRes.rows[0]?.time.getTime() ?? 0
    const sinceLast = now - Math.max(lastResetAt, lastAudit)
    if (resetRunning || sinceLast < RESET_COOLDOWN_MS) {
      throw new HttpError(409, 'Reset ran too recently')
    }

    resetRunning = true
    lastResetAt = now
    const actor = c.get('user').username
    void Promise.resolve()
      .then(resetRunner)
      .then(() => recordAudit(pool, actor, 'reset', 'database'))
      .catch((error: unknown) => {
        console.error(`Reset failed: ${error instanceof Error ? error.message : String(error)}`)
      })
      .finally(() => {
        resetRunning = false
      })
    return c.json({ ok: true, status: 'started' }, 202)
  })
}