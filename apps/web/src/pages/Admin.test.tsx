// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../auth'
import { Admin } from './Admin'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const users = {
  users: [
    { id: 'u1', username: 'demouser', role: 'passenger', demo: true },
    { id: 'u2', username: 'guest-1234', role: 'passenger', demo: false },
  ],
}
const audit = {
  entries: [{ time: '2026-12-31T09:00:00.000Z', username: 'superadmin', action: 'user_create', target: 'guest-1234' }],
}

interface Call {
  method: string
  path: string
  body?: string
}

function stubFetch(calls: Call[], role: 'operator' | 'superadmin'): void {
  document.cookie = 'auth_mark=1; path=/'
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => {
    calls.push({ method: init?.method ?? 'GET', path, body: typeof init?.body === 'string' ? init.body : undefined })
    if (path === '/api/auth/me') {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ user: { username: role === 'superadmin' ? 'superadmin' : 'demoadmin', role } }),
      })
    }
    if (path === '/api/admin/users' && (init?.method ?? 'GET') === 'GET') {
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(users) })
    }
    if (path === '/api/admin/users' && init?.method === 'POST') {
      return Promise.resolve({
        ok: true,
        status: 201,
        json: () => Promise.resolve({ user: { id: 'u3', username: 'guest-5678', role: 'passenger', demo: false }, password: 'secret-pass-1234' }),
      })
    }
    if (path === '/api/admin/audit') {
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(audit) })
    }
    if (path === '/api/admin/reset' && init?.method === 'POST') {
      return Promise.resolve({ ok: true, status: 202, json: () => Promise.resolve({ ok: true, status: 'started' }) })
    }
    return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({ error: 'Not found' }) })
  })
}

function renderAdmin(): void {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/admin']}>
        <AuthProvider>
          <Admin />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('admin page', () => {
  it('shows no access to an operator and never asks for admin data', async () => {
    const calls: Call[] = []
    stubFetch(calls, 'operator')
    renderAdmin()

    expect(await screen.findByRole('heading', { name: 'No access' })).toBeTruthy()
    await new Promise((r) => setTimeout(r, 50))
    expect(calls.some((c) => c.path.startsWith('/api/admin'))).toBe(false)
  })

  it('creates a guest and shows the one-time password', async () => {
    const calls: Call[] = []
    stubFetch(calls, 'superadmin')
    renderAdmin()

    fireEvent.click(await screen.findByRole('button', { name: 'Create guest' }))
    expect(await screen.findByText(/secret-pass-1234/)).toBeTruthy()
    await waitFor(() => {
      const posts = calls.filter((c) => c.method === 'POST' && c.path === '/api/admin/users')
      expect(posts.length).toBe(1)
      expect(posts[0]?.body).toContain('"role":"passenger"')
    })
  })

  it('resets only after an explicit confirmation', async () => {
    const calls: Call[] = []
    stubFetch(calls, 'superadmin')
    renderAdmin()

    await screen.findByRole('button', { name: 'Reset demo data' })
    fireEvent.click(screen.getByRole('button', { name: 'Reset demo data' }))
    // The first click only asks the question — nothing has been sent yet.
    expect(calls.some((c) => c.path === '/api/admin/reset')).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Yes, reset' }))
    await waitFor(() => {
      expect(calls.filter((c) => c.method === 'POST' && c.path === '/api/admin/reset').length).toBe(1)
    })
    expect(await screen.findByText(/Reset started/)).toBeTruthy()
  })
})