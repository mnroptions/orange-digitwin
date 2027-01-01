// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../auth'
import { Wallet } from './Wallet'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

interface Call {
  method: string
  path: string
  body?: string
}

function stubFetch(calls: Call[], wallet = { balance: 500, entries: [] as Array<{ time: string; amount: number; kind: string; ticketId: string | null }> }): void {
  document.cookie = 'auth_mark=1; path=/'
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => {
    calls.push({ method: init?.method ?? 'GET', path, body: typeof init?.body === 'string' ? init.body : undefined })
    if (path === '/api/auth/me') {
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ user: { username: 'demouser', role: 'passenger' } }) })
    }
    if (path === '/api/wallet' && (init?.method ?? 'GET') === 'GET') {
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(wallet) })
    }
    if (path === '/api/wallet/topup' && init?.method === 'POST') {
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ balance: wallet.balance }) })
    }
    return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({ error: 'Not found' }) })
  })
}

function renderWallet(): void {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/wallet']}>
        <AuthProvider>
          <Wallet />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('wallet page', () => {
  it('shows the balance and the movements with their kinds', async () => {
    stubFetch([], {
      balance: 470,
      entries: [
        { time: '2026-12-31T09:00:00.000Z', amount: 500, kind: 'seed', ticketId: null },
        { time: '2026-12-31T09:05:00.000Z', amount: -30, kind: 'ticket', ticketId: 'tk1' },
      ],
    })
    renderWallet()

    expect(await screen.findByText('₹470')).toBeTruthy()
    // The kind label shows up twice: once in the breakdown, once in the movement list.
    expect(screen.getAllByText('Starting balance').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Ticket purchase').length).toBeGreaterThan(0)
    expect(screen.getByText('Simulated money')).toBeTruthy()
    // The balance trend chart carries a screen-reader summary of the balance over time.
    expect(screen.getByRole('img', { name: /Wallet balance/i })).toBeTruthy()
  })

  it('tops up with a single POST on a double click', async () => {
    const calls: Call[] = []
    stubFetch(calls)
    renderWallet()

    const button = await screen.findByRole('button', { name: /\+ ₹100/ })
    fireEvent.click(button)
    fireEvent.click(button)

    await waitFor(() => {
      const posts = calls.filter((c) => c.method === 'POST' && c.path === '/api/wallet/topup')
      expect(posts.length).toBe(1)
      expect(posts[0]?.body).toContain('"amount":100')
    })
    expect(await screen.findByText('Added ₹100 to your wallet.')).toBeTruthy()
  })

  it('shows the refusal reason when the wallet is full', async () => {
    const calls: Call[] = []
    document.cookie = 'auth_mark=1; path=/'
    vi.stubGlobal('fetch', (path: string, init?: RequestInit) => {
      calls.push({ method: init?.method ?? 'GET', path, body: typeof init?.body === 'string' ? init.body : undefined })
      if (path === '/api/auth/me') {
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ user: { username: 'demouser', role: 'passenger' } }) })
      }
      if (path === '/api/wallet' && (init?.method ?? 'GET') === 'GET') {
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ balance: 2000, entries: [] }) })
      }
      if (path === '/api/wallet/topup' && init?.method === 'POST') {
        return Promise.resolve({ ok: false, status: 409, json: () => Promise.resolve({ error: 'Wallet is full' }) })
      }
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({ error: 'Not found' }) })
    })
    renderWallet()

    fireEvent.click(await screen.findByRole('button', { name: /\+ ₹500/ }))
    expect(await screen.findByText('Wallet is full')).toBeTruthy()
  })
})