// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../auth'
import { Revenue } from './Revenue'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const revenue = {
  total: 1200,
  sold: 40,
  refunded: 30,
  byStation: [{ id: 'khapri', amount: 900, sold: 30 }],
  byTrain: [{ trainId: 'o1', line: 'orange', departs: '2026-12-31T10:00:00.000Z', sold: 40, places: 100 }],
  byHour: [{ t: '2026-12-31T10:00:00.000Z', amount: 1200 }],
}

interface Call {
  method: string
  path: string
}

function stubFetch(calls: Call[], role: 'passenger' | 'operator'): void {
  document.cookie = 'auth_mark=1; path=/'
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => {
    calls.push({ method: init?.method ?? 'GET', path })
    if (path === '/api/auth/me') {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ user: { username: role === 'passenger' ? 'demouser' : 'demoadmin', role } }),
      })
    }
    if (path.startsWith('/api/revenue')) {
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(revenue) })
    }
    return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({ error: 'Not found' }) })
  })
}

function renderRevenue(): void {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/revenue']}>
        <AuthProvider>
          <Revenue />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('revenue page', () => {
  it('shows no access to a passenger and never asks for revenue', async () => {
    const calls: Call[] = []
    stubFetch(calls, 'passenger')
    renderRevenue()

    expect(await screen.findByRole('heading', { name: 'No access' })).toBeTruthy()
    await new Promise((r) => setTimeout(r, 50))
    expect(calls.some((c) => c.path.startsWith('/api/revenue'))).toBe(false)
  })

  it('shows the totals, the per-station table and the per-train table for an operator', async () => {
    const calls: Call[] = []
    stubFetch(calls, 'operator')
    renderRevenue()

    expect(await screen.findByText('₹1,200')).toBeTruthy()
    expect(await screen.findByText('Khapri')).toBeTruthy()
    // The train row shows the human label, not the raw id.
    expect(await screen.findByText('Orange ↓ 15:30')).toBeTruthy()
    expect(screen.getByText('40 / 100')).toBeTruthy()
    expect(screen.getByText('40%')).toBeTruthy()
    expect(screen.getByText(/Busiest hour/)).toBeTruthy()
    // The per-line split names the line of each journey's start station.
    expect(screen.getByText('Revenue by line')).toBeTruthy()
    expect(screen.getByText('Orange Line')).toBeTruthy()
    expect(screen.getByText('₹900 · 100%')).toBeTruthy()
  })
})