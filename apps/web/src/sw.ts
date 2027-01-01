/**
 * The service worker source, compiled by vite-plugin-pwa (injectManifest strategy).
 *
 * Rules this worker follows:
 * - build assets (the __WB_MANIFEST list) are cached at install and served
 *   cache-first; entries from previous builds are pruned at the same time.
 * - navigations are network-first, so a refresh always shows the live app;
 *   only when the network fails does the cached offline page appear.
 * - API answers are never cached: requests to /api pass straight through.
 * - the UpdateNotice flow posts SKIP_WAITING; this worker honours it.
 */

type ManifestEntry = { url: string; revision: string | null }

type LifecycleEvent = { waitUntil(promise: Promise<unknown>): void }
type FetchEventLike = { request: Request; respondWith(response: Promise<Response> | Response): void }
type MessageEventLike = { data: unknown }

// Structural view of the service worker scope; the app tsconfig has the DOM lib, not webworker.
type SwScope = {
  addEventListener(type: 'install', listener: (event: LifecycleEvent) => void): void
  addEventListener(type: 'activate', listener: (event: LifecycleEvent) => void): void
  addEventListener(type: 'fetch', listener: (event: FetchEventLike) => void): void
  addEventListener(type: 'message', listener: (event: MessageEventLike) => void): void
  skipWaiting(): void
  location: { origin: string }
}

export {}

declare global {
  interface Window {
    /** Build manifest that vite-plugin-pwa injects at build time. */
    __WB_MANIFEST: ManifestEntry[]
  }
}

const scope = self as unknown as SwScope

/** Single cache for all build assets; stale entries are pruned on install. */
const CACHE = 'twin-assets-v1'

scope.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE)
      const manifest = self.__WB_MANIFEST
      const urls = manifest.map((entry) => new URL(entry.url, scope.location.origin))
      await Promise.all(urls.map((url) => cache.add(new Request(url.href))))
      const keep = new Set(urls.map((url) => url.pathname))
      const keys = await cache.keys()
      await Promise.all(keys.filter((req) => !keep.has(new URL(req.url).pathname)).map((req) => cache.delete(req)))
    })(),
  )
})

scope.addEventListener('activate', (event) => {
  // Drop caches left behind by older worker versions.
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))))
})

scope.addEventListener('message', (event) => {
  const data = event.data as { type?: string } | null
  if (data !== null && data.type === 'SKIP_WAITING') scope.skipWaiting()
})

scope.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  // Everything outside our origin (tile servers etc.) and API traffic goes straight to the network.
  if (url.origin !== scope.location.origin) return
  if (event.request.method !== 'GET') return
  if (url.pathname.startsWith('/api/')) return
  if (event.request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          return await fetch(event.request)
        } catch {
          const offline = await caches.match('/offline.html')
          return offline ?? new Response('<h1>You are offline</h1>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
        }
      })(),
    )
    return
  }
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE)
      return (await cache.match(event.request)) ?? (await fetch(event.request))
    })(),
  )
})