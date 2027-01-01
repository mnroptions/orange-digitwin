// Screenshot one or more SVG diagram files at given animation times; look at the results with the Read tool.
// node tools/diagram-shot.mjs docs/diagrams/phase-1-today.svg [2000,6000]
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from '@playwright/test'
const a = process.argv.slice(2)
const files = a.filter(x => x.endsWith('.svg'))
const times = (a.find(x => x.includes(',')) || '2000,6000').split(',').map(Number)
mkdirSync('/tmp/shots', { recursive: true })
const b = await chromium.launch()
const c = await b.newContext({ viewport: { width: 1200, height: 700 }, colorScheme: 'light' })
const p = await c.newPage()
p.on('pageerror', e => console.log('ERROR', e.message))
for (const f of files) {
  for (const t of times) {
    await p.goto('file://' + resolve(f), { waitUntil: 'load' })
    await p.waitForTimeout(t)
    const out = `/tmp/shots/${f.split('/').pop().replace(/\.svg$/, '')}-${t}.png`
    await p.screenshot({ path: out })
    console.log(out)
  }
}
await b.close()