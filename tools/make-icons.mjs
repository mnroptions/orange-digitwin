// Renders the app icons from our own SVG with Chromium through Playwright.
// node tools/make-icons.mjs   ->  apps/web/public/icons/icon-192.png and icon-512.png
//
// The mark is the logo from src/components/Logo.tsx (an orange with a leaf and the two
// metro lines crossing it) on a navy background:
//   - 192 px, rounded-corner background, mark at 128 px (67%)  -> purpose "any"
//   - 512 px, full-bleed background, mark at 340 px (66%)      -> purpose "any maskable";
//     the mark stays inside the 80% safe circle (radius 204.8 px around the centre).
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'apps', 'web', 'public', 'icons')

function iconSvg(size, cornerRadius, markSize) {
  const scale = markSize / 48 // the logo paths live in a 48-unit viewBox
  const off = (size - markSize) / 2
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" rx="${cornerRadius}" fill="#14202e" />
  <g transform="translate(${off} ${off}) scale(${scale})">
    <circle cx="24" cy="27" r="17" fill="#f97316" />
    <path d="M24 10 C26 5, 31 3.5, 34.5 5 C33 9.5, 28.5 11.5, 24 10.5 Z" fill="#4ade80" />
    <path d="M9 33 L39 21" stroke="#06b6d4" stroke-width="3.4" stroke-linecap="round" />
    <path d="M9 21 L39 33" stroke="#fde68a" stroke-width="3.4" stroke-linecap="round" />
  </g>
</svg>`
}

const icons = [
  { file: 'icon-192.png', size: 192, corner: 40, mark: 128 },
  { file: 'icon-512.png', size: 512, corner: 0, mark: 340 },
]

mkdirSync(outDir, { recursive: true })
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
for (const icon of icons) {
  const page = await browser.newPage({ viewport: { width: icon.size, height: icon.size }, deviceScaleFactor: 1 })
  const html = `<!doctype html><html><head><style>html,body{margin:0;padding:0}</style></head><body>${iconSvg(icon.size, icon.corner, icon.mark)}</body></html>`
  await page.setContent(html, { waitUntil: 'load' })
  await page.screenshot({ path: join(outDir, icon.file) })
  await page.close()
  console.log(`wrote ${icon.file} (${icon.size}x${icon.size})`)
}
await browser.close()