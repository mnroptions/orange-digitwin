/**
 * Service worker registration and update handling.
 * The worker itself is generated at build time by vite-plugin-pwa; this module
 * registers it and tells the app when a new version is ready to activate.
 */

/** Event name that UpdateNotice listens for when a new version is ready. */
export const UPDATE_EVENT = 'twin:pwa-update'

function notifyUpdate(): void {
  window.dispatchEvent(new CustomEvent(UPDATE_EVENT))
}

/** Registers the generated service worker; a no-op outside a production browser build. */
export function registerPWA(): void {
  if (!import.meta.env.PROD) return
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  void import('workbox-window')
    .then(({ Workbox }) => {
      const worker = new Workbox('/sw.js')
      worker.addEventListener('waiting', (event) => {
        // A new worker finished installing and is waiting; if an older worker
        // still controls this page, a new version is ready to activate.
        if (event.isUpdate !== false && navigator.serviceWorker.controller !== null) notifyUpdate()
      })
      void worker
        .register()
        .then(() => navigator.serviceWorker.getRegistration())
        .then((registration) => {
          // The new version may already have been installed before this page load.
          if (registration !== undefined && registration.waiting !== null && navigator.serviceWorker.controller !== null) notifyUpdate()
        })
        .catch(() => {
          // Registration failed (for example on the dev server, which has no worker): stay quiet.
        })
    })
    .catch(() => {})
}

/** Activates a waiting worker and reloads once the new version controls the page. */
export function applyUpdate(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  void navigator
    .serviceWorker.getRegistration()
    .then((registration) => {
      const waiting = registration?.waiting
      if (waiting === null || waiting === undefined) return
      // The generated worker listens for this message and calls skipWaiting().
      waiting.postMessage({ type: 'SKIP_WAITING' })
      navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true })
    })
    .catch(() => {})
}