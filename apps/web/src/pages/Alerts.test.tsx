// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../auth'
import { Alerts } from './Alerts'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const openAlert = {
  id: 'a1',
  sourceId: 'sitabuldi',
  sourceName: 'Sitabuldi',
  metric: 'passengers',
  value: 900,
  limit: 800,
  createdAt: '2026-12-31T04:00:00.000Z',
  acknowledgedAt: null,
  acknowledgedBy: null,
  note: null,
}

interface Call {
  method: string
  path: string
  body?: string
}

function stubFetch(role: 'passenger' | 'operator', calls: Call[]): void {
  document.cookie = 'auth_mark=1; path=/'
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => {
    calls.push({ method: init?.method ?? 'GET', path, body: typeof init?.body === 'string' ? init.body : undefined })
    if (path === '/api/auth/me') {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ user: { username: role === 'passenger' ? 'demouser' : 'demoadmin', role } }),
      })
    }
    if (path === '/api/alerts') {
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ alerts: [openAlert] }) })
    }
    if (path === '/api/alerts/a1/ack') {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            alert: { ...openAlert, acknowledgedAt: '2026-12-31T05:00:00.000Z', acknowledgedBy: 'demoadmin', note: 'team_sent' },
          }),
      })
    }
    return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({ error: 'Not found' }) })
  })
}

function renderAlerts(): void {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/alerts']}>
        <AuthProvider>
          <Alerts />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('alerts page', () => {
  it('shows no acknowledge controls to a passenger', async () => {
    const calls: Call[] = []
    stubFetch('passenger', calls)
    renderAlerts()

    expect(await screen.findByText('Open alerts (1)')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Acknowledge' })).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'Note for Sitabuldi' })).toBeNull()
    expect(screen.getByText('Only operators and super admins can acknowledge alerts.')).toBeTruthy()
    expect(calls.some((c) => c.path === '/api/alerts/a1/ack')).toBe(false)
  })

  it('acknowledges with the chosen note for an operator', async () => {
    const calls: Call[] = []
    stubFetch('operator', calls)
    renderAlerts()

    const button = await screen.findByRole('button', { name: 'Acknowledge' })
    fireEvent.change(screen.getByRole('combobox', { name: 'Note for Sitabuldi' }), { target: { value: 'team_sent' } })
    fireEvent.click(button)

    await waitFor(() => {
      const ack = calls.filter((c) => c.method === 'POST' && c.path === '/api/alerts/a1/ack')
      expect(ack.length).toBe(1)
      expect(ack[0]?.body).toContain('team_sent')
    })
  })
})