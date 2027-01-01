// One-off verification: service worker + offline deep-link fallback.
import { chromium } from '@playwright/test'
const B = 'http://127.0.0.1:8080'
const b = await chromium.launch()
const c = await b.newContext()
const p = await c.newPage()

await p.goto(B + '/', { waitUntil: 'networkidle' })
await p.evaluate(() => navigator.serviceWorker.ready)
const sw = await p.evaluate(() => navigator.serviceWorker.controller?.scriptURL ?? 'none')
console.log('controller:', sw)

await c.setOffline(true)
for (const path of ['/dashboard', '/settings', '/definitely-not-a-route']) {
  await p.goto(B + path, { waitUntil: 'load' })
  const text = await p.textContent('body')
  console.log(path, '->', text.includes('You are offline') ? 'OFFLINE PAGE OK' : 'MISSING offline text: ' + text.slice(0, 120))
}

await c.setOffline(false)
await p.goto(B + '/', { waitUntil: 'networkidle' })
console.log('back online:', await p.title())
await b.close()