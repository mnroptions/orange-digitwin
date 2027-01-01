import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const html = readFileSync(join(__dirname, '..', 'public', 'offline.html'), 'utf-8')

describe('offline page', () => {
  it('says You are offline', () => {
    expect(html).toContain('You are offline')
  })

  it('carries the exact footer', () => {
    expect(html).toContain('Simulation. Not an official service of Maha Metro or the city.')
  })

  it('has a skip link and a main landmark', () => {
    expect(html).toContain('href="#main"')
    expect(html).toContain('id="main"')
    expect(html).toMatch(/<main[^>]+id="main"/)
  })

  it('offers a way to try again', () => {
    expect(html).toMatch(/<a[^>]+href="\/"/)
  })
})