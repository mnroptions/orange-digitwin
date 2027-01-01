// Keyboard + phone accessibility audit for the pages of this stage.
// node tools/a11y.mjs [--page /path]... (default: the full list below)
// Checks at 375x800, light and dark: horizontal overflow, skip link, tab order vs DOM order,
// accessible names, touch targets >= 40px, text contrast AA, console errors.
import { chromium } from '@playwright/test'
const a = process.argv.slice(2)
const only = a.filter(x => x.startsWith('/'))
const B = 'http://127.0.0.1:8080'
const PAGES = ['/', '/login', '/dashboard', '/map', '/city', '/stations', '/stations/agrasen-square', '/alerts', '/settings', '/no-such-page', '/offline.html']
const b = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })

async function auditPage(context, path) {
  const p = await context.newPage()
  const errors = []
  p.on('pageerror', e => errors.push(e.message))
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await p.goto(B + path, { waitUntil: 'load' })
  await p.waitForTimeout(1500)

  const report = await p.evaluate(() => {
    const out = { overflow: document.documentElement.scrollWidth - window.innerWidth, skipLink: null, focusOrder: [], unnamed: [], smallTargets: [], contrast: [], gradients: [] }
    const isVisible = el => {
      const r = el.getBoundingClientRect()
      const cs = getComputedStyle(el)
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'
    }
    const describe = el => {
      const t = (el.textContent || '').trim().slice(0, 40)
      return `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}${t ? ` "${t}"` : ''}`
    }
    // 1. accessible names + touch targets
    // disabled controls are not tabbable, and only the checked radio of each group
    // takes a tab stop (siblings move with arrow keys) — so leave both out of the order check
    const focusables = Array.from(document.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])'))
      .filter(el => isVisible(el) && !el.matches(':disabled') && !(el.tagName === 'INPUT' && el.type === 'radio' && !el.checked))
    focusables.forEach((el, i) => el.setAttribute('data-a11y-idx', String(i)))
    for (const el of focusables) {
      const label = (el.getAttribute('aria-label') || el.getAttribute('title') ||
        (el.getAttribute('aria-labelledby') ? (document.getElementById(el.getAttribute('aria-labelledby'))?.textContent || '') : '') ||
        (el.labels && el.labels[0]?.textContent) || (el.textContent || '')).trim()
      if (!label) out.unnamed.push(describe(el))
      const r = el.getBoundingClientRect()
      if (r.width < 40 || r.height < 40) out.smallTargets.push(`${describe(el)} ${Math.round(r.width)}x${Math.round(r.height)}`)
    }
    // 2. contrast of every element with own text
    const lum = ([r, g, b]) => {
      const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
    }
    // Normalize any color the browser understands (rgb(), oklab(), color(srgb ...),
    // named colors) to exact RGBA by painting it on a 1x1 canvas and reading the
    // pixel back. A naive number-extraction regex would misread oklab's 0-1
    // floats as near-black channels and report false contrast failures.
    const cv = document.createElement('canvas')
    cv.width = 1
    cv.height = 1
    const cx = cv.getContext('2d', { willReadFrequently: true })
    const parseColor = str => {
      if (!str || str === 'none' || str === 'currentcolor') return null
      cx.clearRect(0, 0, 1, 1)
      cx.fillStyle = str
      cx.fillRect(0, 0, 1, 1)
      const d = cx.getImageData(0, 0, 1, 1).data
      const alpha = d[3] / 255
      if (alpha === 0) return null
      return { rgb: [d[0], d[1], d[2]], alpha }
    }
    const backgroundOf = el => {
      let node = el
      const stack = []
      while (node && node !== document.documentElement) {
        const cs = getComputedStyle(node)
        if (cs.backgroundImage !== 'none') return { kind: 'image' }
        const c = parseColor(cs.backgroundColor)
        if (c && c.alpha > 0) stack.push(c)
        node = node.parentElement
      }
      // blend from innermost outward over the page background
      let base = [255, 255, 255]
      for (const c of stack.reverse()) base = c.rgb.map((v, i) => v * c.alpha + base[i] * (1 - c.alpha))
      return { kind: 'solid', rgb: base }
    }
    const all = document.querySelectorAll('body *')
    for (const el of all) {
      const hasText = Array.from(el.childNodes).some(n => n.nodeType === 3 && n.textContent.trim())
      if (!hasText || !isVisible(el)) continue
      const cs = getComputedStyle(el)
      // SVG text renders with its `fill` property, not CSS `color`
      const fgStr = el.closest('svg') !== null && cs.fill !== 'none' ? cs.fill : cs.color
      const fg = parseColor(fgStr)
      const bg = backgroundOf(el)
      if (!fg || !bg) continue
      if (bg.kind === 'image') { out.gradients.push(describe(el)); continue }
      const size = parseFloat(cs.fontSize)
      const weight = parseInt(cs.fontWeight, 10) || 400
      const large = size >= 24 || (size >= 18.66 && weight >= 700)
      const l1 = lum([fg.rgb[0], fg.rgb[1], fg.rgb[2]])
      const l2 = lum(bg.rgb)
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
      const need = large ? 3 : 4.5
      if (ratio < need - 0.01) out.contrast.push(`${describe(el)} ${ratio.toFixed(2)}:1 (needs ${need}) color=${fgStr} bg=rgb(${bg.rgb.map(Math.round).join(',')})`)
    }
    return out
  })

  // 3. keyboard: first Tab must reach the skip link; then tab order must follow DOM order
  const focusCount = await p.evaluate(() => document.querySelectorAll('[data-a11y-idx]').length)
  await p.evaluate(() => document.querySelector('h1, h2, main')?.scrollIntoView())
  const order = []
  for (let i = 0; i < focusCount + 2; i++) {
    await p.keyboard.press('Tab')
    order.push(await p.evaluate(() => {
      const el = document.activeElement
      if (!el || el === document.body) return 'body'
      const idx = el.getAttribute?.('data-a11y-idx')
      return idx !== null && idx !== undefined ? Number(idx) : 'other:' + (el.tagName || '?')
    }))
  }
  const first = order[0]
  // only compare the first pass: after the last element focus wraps to browser
  // UI and back to the start, so stop at the first repeat or non-numeric entry
  const nums = []
  for (const v of order) {
    if (typeof v !== 'number' || nums.includes(v)) break
    nums.push(v)
  }
  const increasing = nums.every((v, i) => i === 0 || v >= nums[i - 1])
  const reachesAll = nums.length === focusCount
  report.focusOrder = { first, increasing, reachesAll, focusCount }
  report.errors = errors
  await p.close()
  return report
}

for (const scheme of ['light', 'dark']) {
  for (const path of only.length ? only : PAGES) {
    const context = await b.newContext({ viewport: { width: 375, height: 800 }, colorScheme: scheme })
    if (path !== '/login' && path !== '/offline.html') {
      const r = await context.request.post(B + '/api/auth/login', { data: { username: 'demoadmin', password: 'demoadmin' }, headers: { origin: B } })
      if (!r.ok()) console.log('sign-in failed', r.status)
    }
    const rep = await auditPage(context, path)
    console.log(`\n=== ${scheme} ${path}`)
    console.log(`  overflow: ${rep.overflow}px | tab order: first=${rep.focusOrder.first} increasing=${rep.focusOrder.increasing} reachesAll=${rep.focusOrder.reachesAll} count=${rep.focusOrder.focusCount}`)
    if (rep.smallTargets.length) console.log('  small targets:\n    ' + rep.smallTargets.join('\n    '))
    if (rep.unnamed.length) console.log('  unnamed controls:\n    ' + rep.unnamed.join('\n    '))
    if (rep.contrast.length) console.log('  contrast:\n    ' + rep.contrast.join('\n    '))
    if (rep.gradients.length) console.log('  gradient backgrounds (manual check):\n    ' + rep.gradients.join('\n    '))
    if (rep.errors.length) console.log('  console errors:\n    ' + rep.errors.slice(0, 5).join('\n    '))
    await context.close()
  }
}
await b.close()