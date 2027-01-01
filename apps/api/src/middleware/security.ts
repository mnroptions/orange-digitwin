import type { Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { HttpError } from '../http/errors'
import type { AppEnv } from '../http/env'

/** Requests with a body larger than this get a 413. */
export const MAX_BODY_BYTES = 16 * 1024

/** The strict Content-Security-Policy of the app; still allows the bundled web app. */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "frame-src 'none'",
  "worker-src 'self'",
].join('; ')

/**
 * Adds the security headers to every response: CSP, nosniff, frame denial,
 * referrer policy, and `Cache-Control: no-store` for /api (never cached).
 */
export function securityHeaders() {
  return async (c: Context<AppEnv>, next: () => Promise<void>): Promise<void> => {
    await next()
    const headers = c.res.headers
    headers.set('Content-Security-Policy', CONTENT_SECURITY_POLICY)
    headers.set('X-Content-Type-Options', 'nosniff')
    headers.set('X-Frame-Options', 'DENY')
    headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
    headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    if (c.req.path.startsWith('/api')) headers.set('Cache-Control', 'no-store')
  }
}

/** Rejects bodies over 16 KB with a 413 JSON error. */
export const bodyTooLarge = bodyLimit({
  maxSize: MAX_BODY_BYTES,
  onError: () => {
    throw new HttpError(413, 'Request body too large')
  },
})

/** The origin the server believes it is served from. */
function requestOrigin(c: Context<AppEnv>, trustProxy: boolean): string {
  const url = new URL(c.req.url)
  if (!trustProxy) return url.origin
  const proto = firstCsv(c.req.header('x-forwarded-proto')) ?? url.protocol.slice(0, -1)
  const host = firstCsv(c.req.header('x-forwarded-host')) ?? url.host
  return `${proto}://${host}`
}

function firstCsv(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  const parts = value
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '')
  return parts[0]
}

/**
 * Middleware: a changing request (POST, PATCH, DELETE, ...) that carries an
 * Origin header from another origin gets a 403. Requests without an Origin
 * header (curl, same-origin tools) pass through.
 */
export function originGuard(trustProxy: boolean) {
  return async (c: Context<AppEnv>, next: () => Promise<void>): Promise<void> => {
    const method = c.req.method
    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
      const origin = c.req.header('origin')
      if (origin !== undefined && origin !== '' && origin !== requestOrigin(c, trustProxy)) {
        throw new HttpError(403, 'Origin not allowed')
      }
    }
    await next()
  }
}