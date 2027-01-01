import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

const N = 8192
const R = 8
const P = 1
const KEY_LENGTH = 64
const MAX_MEMORY = 64 * 1024 * 1024

function derive(password: string, salt: Buffer, n: number, r: number, p: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, KEY_LENGTH, { N: n, r, p, maxmem: MAX_MEMORY }, (err, key) => {
      if (err) reject(err)
      else resolve(key)
    })
  })
}

/** Hashes a password with scrypt (N = 8192, async), format `scrypt$N$r$p$salt$hash`. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const derived = await derive(password, salt, N, R, P)
  return `scrypt$${N}$${R}$${P}$${salt.toString('hex')}$${derived.toString('hex')}`
}

/** Checks a password against a stored hash; never throws on malformed input. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false
  const [, nStr, rStr, pStr, saltHex, hashHex] = parts
  const n = Number.parseInt(nStr, 10)
  const r = Number.parseInt(rStr, 10)
  const p = Number.parseInt(pStr, 10)
  if (!Number.isFinite(n) || !Number.isFinite(r) || !Number.isFinite(p) || n <= 0 || r <= 0 || p <= 0) return false
  const expected = Buffer.from(hashHex, 'hex')
  const salt = Buffer.from(saltHex, 'hex')
  if (expected.length !== KEY_LENGTH || salt.length === 0) return false
  try {
    const derived = await derive(password, salt, n, r, p)
    return timingSafeEqual(derived, expected)
  } catch {
    return false
  }
}