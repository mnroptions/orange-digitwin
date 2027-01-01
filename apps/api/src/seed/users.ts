import type { Queryable } from '../db/client'
import type { Role } from '@twin/shared'
import { hashPassword } from '../auth/password'
import { insertRows } from './bulk'
import { mulberry32, uuidFromRandom } from './prng'

export interface DemoAccount {
  username: string
  password: string
  role: Role
}

/** The three demo accounts of the app. */
export const DEMO_ACCOUNTS: DemoAccount[] = [
  { username: 'demouser', password: 'demouser', role: 'passenger' },
  { username: 'demoadmin', password: 'demoadmin', role: 'operator' },
  { username: 'superadmin', password: 'superadmin', role: 'superadmin' },
]

export { hashPassword }

export interface SeededUser {
  id: string
  username: string
  role: Role
}

/** Inserts the three demo accounts, their wallets and the seed balance entries. */
export async function seedUsers(pool: Queryable): Promise<SeededUser[]> {
  const userRows: [string, string, string, Role, boolean][] = []
  const walletRows: [string, number][] = []
  const entryRows: [string, Date, number, string, null][] = []
  const seeded: SeededUser[] = []
  for (const account of DEMO_ACCOUNTS) {
    const id = uuidFor(account.username)
    const hash = await hashPassword(account.password)
    userRows.push([id, account.username, hash, account.role, true])
    walletRows.push([id, 500])
    entryRows.push([id, new Date(), 500, 'seed', null])
    seeded.push({ id, username: account.username, role: account.role })
  }
  await insertRows(pool, 'users', ['id', 'username', 'password_hash', 'role', 'demo'], userRows)
  await insertRows(pool, 'wallets', ['user_id', 'balance'], walletRows)
  await insertRows(pool, 'wallet_entries', ['user_id', 'time', 'amount', 'kind', 'ticket_id'], entryRows)
  return seeded
}

/** Deterministic UUID per demo account name, so re-seeding keeps stable ids. */
function uuidFor(username: string): string {
  let h = 2166136261
  for (let i = 0; i < username.length; i++) {
    h ^= username.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return uuidFromRandom(mulberry32(h))
}