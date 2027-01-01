// Pictures of the running app for your own review; look at them with the Read tool.
// node tools/shot.mjs /map "/stations/sitabuldi" [--phone] [--dark] [--public] [--passenger|--admin] [--full]    -> /tmp/shots/*.png
import { mkdirSync } from 'node:fs'
import { chromium } from '@playwright/test'
const a = process.argv.slice(2), has = f => a.includes('--' + f), paths = a.filter(x => x.startsWith('/')), B = 'http://127.0.0.1:8080'
mkdirSync('/tmp/shots', { recursive: true }); const b = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] }), c = await b.newContext({ viewport: has('phone') ? { width: 375, height: 800 } : { width: 1360, height: 860 }, colorScheme: has('dark') ? 'dark' : 'light' }), p = await c.newPage()
if (!has('public')) { const u = has('passenger') ? 'demouser' : has('admin') ? 'superadmin' : 'demoadmin', r = await c.request.post(B + '/api/auth/login', { data: { username: u, password: u }, headers: { origin: B } }); if (!r.ok()) console.log('sign-in failed', r.status()) }
for (const path of paths) { const e = []; const on = x => e.push(x.message); p.on('pageerror', on); const con = m => m.type() === 'error' && e.push(m.text()); p.on('console', con)
  await p.goto(B + path, { waitUntil: 'load' }); await p.waitForTimeout(1500); const f = `/tmp/shots/${(path.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'home')}${has('phone') ? '-phone' : ''}${has('dark') ? '-dark' : ''}.png`
  const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); await p.screenshot({ path: f, fullPage: has('full') }); console.log(f, e.length ? 'ERRORS: ' + e.join(' | ').slice(0, 600) : 'no errors', over > 1 ? `PAGE IS ${over}px TOO WIDE` : ''); p.off('pageerror', on); p.off('console', con) }
await b.close()
