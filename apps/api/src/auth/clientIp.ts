import type { Context } from 'hono'
import type { AppEnv } from '../http/env'

/**
 * The address of the client: the last entry of X-Forwarded-For when the app
 * trusts a proxy, otherwise the connection address of the request.
 */
export function clientIp(c: Context<AppEnv>, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = c.req.header('x-forwarded-for')
    if (forwarded !== undefined) {
      const entries = forwarded
        .split(',')
        .map((entry) => entry.trim())
        .filter((entry) => entry !== '')
      const last = entries[entries.length - 1]
      if (last !== undefined && last !== '') return last
    }
  }
  return c.env?.incoming?.socket?.remoteAddress ?? 'unknown'
}