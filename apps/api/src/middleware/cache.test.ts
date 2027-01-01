import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import type { AppEnv } from '../http/env'
import { ASSET_CACHE, NO_CACHE, cacheControl, cacheControlFor } from './cache'

describe('cache control policy', () => {
  it('never caches API answers', () => {
    expect(cacheControlFor('/api')).toBeNull()
    expect(cacheControlFor('/api/live')).toBeNull()
  })

  it('keeps hashed build assets for a year', () => {
    expect(cacheControlFor('/assets/index-abc123.js')).toBe(ASSET_CACHE)
    expect(ASSET_CACHE).toBe('public, max-age=31536000, immutable')
  })

  it('revalidates HTML, the service worker and the manifest', () => {
    expect(NO_CACHE).toBe('no-cache')
    for (const path of ['/', '/offline.html', '/sw.js', '/manifest.webmanifest', '/deep/link', '/icons/icon-192.png']) {
      expect(cacheControlFor(path)).toBe(NO_CACHE)
    }
  })

  it('sets the Cache-Control header on responses through the middleware', async () => {
    const app = new Hono<AppEnv>()
    app.use('*', cacheControl())
    app.get('/', (c) => c.text('page'))
    app.get('/sw.js', (c) => c.text('// service worker'))
    app.get('/assets/thing.js', (c) => c.text('// asset'))
    app.get('/api/health', (c) => c.json({ ok: true }))

    const page = await app.request('/')
    expect(page.headers.get('cache-control')).toBe(NO_CACHE)
    const sw = await app.request('/sw.js')
    expect(sw.headers.get('cache-control')).toBe(NO_CACHE)
    const asset = await app.request('/assets/thing.js')
    expect(asset.headers.get('cache-control')).toBe(ASSET_CACHE)
    const api = await app.request('/api/health')
    expect(api.headers.get('cache-control')).toBeNull()
  })
})