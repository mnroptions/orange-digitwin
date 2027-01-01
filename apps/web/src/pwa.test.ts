// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { UPDATE_EVENT, applyUpdate, registerPWA } from './pwa'

describe('service worker registration', () => {
  it('names the event the update notice listens for', () => {
    expect(UPDATE_EVENT).toBe('twin:pwa-update')
  })

  it('does nothing in a non-production build, even without a service worker', () => {
    // jsdom has no navigator.serviceWorker; registerPWA must not throw.
    expect(() => registerPWA()).not.toThrow()
  })

  it('stays quiet when there is no service worker to update', () => {
    expect(() => applyUpdate()).not.toThrow()
  })
})