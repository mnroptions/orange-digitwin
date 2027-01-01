// Real-browser probe: WebGL unavailable -> the 3D page must fall back to the 2D map.
import { chromium } from '@playwright/test'
const B = 'http://127.0.0.1:8080'
const b = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const c = await b.newContext({ viewport: { width: 1360, height: 860 } })
await c.addInitScript(() => {
  const real = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (id, ...rest) {
    if (String(id).includes('webgl') || id === 'experimental-webgl') return null
    return real.call(this, id, ...rest)
  }
})
const p = await c.newPage()
const errors = []
p.on('pageerror', m => errors.push(m.message))
await c.request.post(B + '/api/auth/login', { data: { username: 'demouser', password: 'demouser' }, headers: { origin: B } })
await p.goto(B + '/city?at=2026-12-30T09:00:00%2B05:30', { waitUntil: 'load' })
await p.waitForTimeout(2500)
const fallbackText = await p.getByText('3D is not available on this device.').count()
const twinMap = await p.locator('[data-testid="twin-map"]').count()
const trains = await p.locator('[data-testid="city-3d"]').getAttribute('data-trains')
const slider = await p.locator('#city-time-slider').count()
console.log(JSON.stringify({ fallbackText, twinMap, trains, slider, errors }, null, 2))
await b.close()