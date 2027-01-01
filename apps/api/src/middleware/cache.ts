import type { MiddlewareHandler } from 'hono'
import type { AppEnv } from '../http/env'

/** Hashed build assets: safe to keep in browser caches for a year. */
export const ASSET_CACHE = 'public, max-age=31536000, immutable'
/** HTML, the service worker and the manifest must always revalidate, or the
 * browser would keep serving an old page instead of the offline page. */
export const NO_CACHE = 'no-cache'

/** The Cache-Control value for a path, or null when no static policy applies. */
export function cacheControlFor(path: string): string | null {
  // /api responses are never cached; the security middleware already marks them no-store.
  if (path.startsWith('/api')) return null
  if (path.startsWith('/assets/')) return ASSET_CACHE
  return NO_CACHE
}

/** Sets Cache-Control on static responses: assets for a year, everything else no-cache. */
export function cacheControl(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    await next()
    const value = cacheControlFor(c.req.path)
    if (value !== null) c.res.headers.set('Cache-Control', value)
  }
}