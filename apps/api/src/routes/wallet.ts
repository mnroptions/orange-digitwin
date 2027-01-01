import type { Hono } from 'hono'
import { topUpSchema, toIndiaIso, WALLET_MAX_BALANCE } from '@twin/shared'
import { withTransaction } from '../db/transaction'
import { HttpError } from '../http/errors'
import { jsonBody, parseBody } from '../http/validate'
import type { AppEnv } from '../http/env'
import type { RouteDeps } from './deps'

/** Thrown when the top-up would cross the maximum balance. */
const WALLET_FULL = Symbol('wallet-full')

/** The wallet: current balance and the full history of entries. */
export function registerWalletRoutes(app: Hono<AppEnv>, deps: RouteDeps): void {
  const { pool } = deps

  app.get('/api/wallet', async (c) => {
    const user = c.get('user')
    const balanceRes = await pool.query<{ balance: number }>(`SELECT balance FROM wallets WHERE user_id = $1`, [user.id])
    const entriesRes = await pool.query<{ time: Date; amount: number; kind: string; ticket_id: string | null }>(
      `SELECT time, amount, kind, ticket_id FROM wallet_entries WHERE user_id = $1 ORDER BY time ASC, id ASC`,
      [user.id],
    )
    return c.json({
      balance: balanceRes.rows[0]?.balance ?? 0,
      entries: entriesRes.rows.map((entry) => ({
        time: toIndiaIso(entry.time),
        amount: entry.amount,
        kind: entry.kind,
        ticketId: entry.ticket_id,
      })),
    })
  })

  app.post('/api/wallet/topup', async (c) => {
    const user = c.get('user')
    const body = parseBody(topUpSchema, await jsonBody(c))
    const amount = body.amount
    try {
      const result = await withTransaction(pool, async (client) => {
        const res = await client.query<{ balance: number }>(
          `UPDATE wallets SET balance = balance + $1 WHERE user_id = $2 AND balance + $1 <= $3 RETURNING balance`,
          [amount, user.id, WALLET_MAX_BALANCE],
        )
        if ((res.rowCount ?? 0) === 0) throw WALLET_FULL
        await client.query(
          `INSERT INTO wallet_entries (user_id, time, amount, kind, ticket_id) VALUES ($1, now(), $2, 'topup', NULL)`,
          [user.id, amount],
        )
        return res.rows[0]?.balance ?? 0
      })
      return c.json({ balance: result }, 200)
    } catch (error) {
      if (error === WALLET_FULL) throw new HttpError(409, 'Wallet is full')
      throw error
    }
  })
}