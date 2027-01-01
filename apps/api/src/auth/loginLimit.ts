import type { Queryable } from '../db/client'

/** Failed sign-ins allowed per (name, address) before the 429 kicks in. */
export const LOGIN_FAILURE_LIMIT = 10

/** How far back the failed sign-ins are counted, in minutes. */
export const LOGIN_FAILURE_WINDOW_MINUTES = 10

/** Failed sign-ins for one (name, address) within the last 10 minutes. */
export async function recentFailureCount(pool: Queryable, username: string, ip: string): Promise<number> {
  const res = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count
     FROM login_attempts
     WHERE name = $1 AND ip = $2 AND at > now() - ($3 || ' minutes')::interval`,
    [username, ip, String(LOGIN_FAILURE_WINDOW_MINUTES)],
  )
  return res.rows[0]?.count ?? 0
}

/** Records one failed sign-in for a (name, address). */
export async function recordFailure(pool: Queryable, username: string, ip: string): Promise<void> {
  await pool.query(`INSERT INTO login_attempts (name, ip, at) VALUES ($1, $2, now())`, [username, ip])
}

/** Forgets the failed sign-ins of a (name, address); called after a success. */
export async function clearFailures(pool: Queryable, username: string, ip: string): Promise<void> {
  await pool.query(`DELETE FROM login_attempts WHERE name = $1 AND ip = $2`, [username, ip])
}