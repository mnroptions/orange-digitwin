import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createApp } from './app'

function makeWebRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'twin-web-'))
  writeFileSync(
    join(dir, 'index.html'),
    '<!doctype html><html><head><title>Orange DigiTwin</title></head><body><div id="root"></div></body></html>',
  )
  return dir
}

describe('createApp', () => {
  it('reports health with 200 and ok when the database answers', async () => {
    const app = createApp({ healthCheck: () => true })
    const res = await app.request('/api/health')
    expect(res.status).toBe(200)
    const body = (await res.json()) as Record<string, unknown>
    expect(body).toEqual({ ok: true })
  })

  it('reports 503 with a JSON error when the database is down', async () => {
    const app = createApp({ healthCheck: () => false })
    const res = await app.request('/api/health')
    expect(res.status).toBe(503)
    const body = (await res.json()) as Record<string, unknown>
    expect(body.error).toBe('Database is not reachable')
  })

  it('refuses unknown API routes from anonymous clients with a JSON 401', async () => {
    const app = createApp()
    const res = await app.request('/api/does-not-exist')
    expect(res.status).toBe(401)
    expect(res.headers.get('content-type'))?.toContain('application/json')
    const body = (await res.json()) as Record<string, unknown>
    expect(body.error).toBe('Sign in required')
  })

  it('serves the built web app and falls back to index.html for deep links', async () => {
    const webRoot = makeWebRoot()
    try {
      const app = createApp({ webRoot })
      const root = await app.request('/')
      expect(root.status).toBe(200)
      expect(await root.text()).toContain('Orange DigiTwin')

      const deep = await app.request('/some/deep/link')
      expect(deep.status).toBe(200)
      expect(await deep.text()).toContain('Orange DigiTwin')

      const api404 = await app.request('/api/missing')
      expect(api404.status).toBe(401)
    } finally {
      rmSync(webRoot, { recursive: true, force: true })
    }
  })
})