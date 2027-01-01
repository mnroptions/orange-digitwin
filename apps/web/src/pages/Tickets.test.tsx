// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../auth'
import { Tickets } from './Tickets'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const leg = { trainId: 'o1', line: 'orange', from: 'khapri', to: 'sitabuldi', departs: '2026-12-31T10:00:00.000Z', arrives: '2026-12-31T10:25:00.000Z', km: 12 }
const ticket = { id: 'tk1', from: 'khapri', to: 'sitabuldi', legs: [leg], amount: 30, status: 'valid', code: 'AB12CD34', boughtAt: '2026-12-31T09:00:00.000Z' }
const offer = { id: 'of1', from: 'khapri', to: 'sitabuldi', legs: [leg], amount: 30, mine: false }

interface Call {
  method: string
  path: string
  body?: string
}

function stubFetch(calls: Call[], walletBalance = 500): void {
  document.cookie = 'auth_mark=1; path=/'
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => {
    calls.push({ method: init?.method ?? 'GET', path, body: typeof init?.body === 'string' ? init.body : undefined })
    if (path === '/api/auth/me') {
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ user: { username: 'demouser', role: 'passenger' } }) })
    }
    if (path.startsWith('/api/journeys')) {
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ journeys: [{ legs: [leg], amount: 30, left: 5 }] }) })
    }
    if (path === '/api/tickets' && (init?.method ?? 'GET') === 'GET') {
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ tickets: [ticket] }) })
    }
    if (path === '/api/tickets' && init?.method === 'POST') {
      return Promise.resolve({ ok: true, status: 201, json: () => Promise.resolve({ ticket, balance: 470 }) })
    }
    if (path === '/api/tickets/tk1/refund') {
      return Promise.resolve({ ok: false, status: 409, json: () => Promise.resolve({ error: 'Refund is not possible' }) })
    }
    if (path === '/api/gates' && init?.method === 'POST') {
      return Promise.resolve({ ok: false, status: 409, json: () => Promise.resolve({ error: 'Wrong station for entering' }) })
    }
    if (path === '/api/offers') {
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ offers: [offer] }) })
    }
    if (path === '/api/offers/of1/buy') {
      return Promise.resolve({ ok: true, status: 201, json: () => Promise.resolve({ ticket, balance: 440 }) })
    }
    if (path === '/api/wallet') {
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ balance: walletBalance, entries: [] }) })
    }
    return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({ error: 'Not found' }) })
  })
}

function renderTickets(): void {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/tickets']}>
        <AuthProvider>
          <Tickets />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

async function chooseJourney(): Promise<void> {
  fireEvent.change(screen.getByRole('combobox', { name: 'From' }), { target: { value: 'khapri' } })
  fireEvent.change(screen.getByRole('combobox', { name: 'To' }), { target: { value: 'sitabuldi' } })
  await screen.findAllByRole('button', { name: 'Buy' })
}

describe('tickets page', () => {
  it('shows the simulation badge and buys one journey with a single POST on a double click', async () => {
    const calls: Call[] = []
    stubFetch(calls)
    renderTickets()

    expect(screen.getByText('Simulated tickets, no real money')).toBeTruthy()
    await chooseJourney()

    const buyButtons = screen.getAllByRole('button', { name: 'Buy' })
    const journeyBuy = buyButtons[0] as HTMLElement
    fireEvent.click(journeyBuy)

    // The confirmation sheet opens before any payment: fare and balance before → after.
    const dialog = await screen.findByRole('dialog', { name: 'Confirm purchase' })
    expect(within(dialog).getByText('₹30')).toBeTruthy()
    expect(within(dialog).getByText('₹470')).toBeTruthy()

    const confirm = within(dialog).getByRole('button', { name: 'Confirm and pay' })
    fireEvent.click(confirm)
    fireEvent.click(confirm) // the second click must not start another request

    await waitFor(() => {
      const posts = calls.filter((c) => c.method === 'POST' && c.path === '/api/tickets')
      expect(posts.length).toBe(1)
      expect(posts[0]?.body).toContain('"requestId"')
      expect(posts[0]?.body).toContain('khapri')
    })
    await screen.findByText('Ticket bought. It is in your tickets below.')
  })

  it('cancels the purchase from the confirmation sheet without paying', async () => {
    const calls: Call[] = []
    stubFetch(calls)
    renderTickets()

    await chooseJourney()
    fireEvent.click(screen.getAllByRole('button', { name: 'Buy' })[0] as HTMLElement)
    const dialog = await screen.findByRole('dialog', { name: 'Confirm purchase' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(calls.filter((c) => c.method === 'POST' && c.path === '/api/tickets').length).toBe(0)
  })

  it('disables the confirm button when the wallet cannot cover the fare', async () => {
    const calls: Call[] = []
    stubFetch(calls, 20)
    renderTickets()

    await chooseJourney()
    fireEvent.click(screen.getAllByRole('button', { name: 'Buy' })[0] as HTMLElement)
    const dialog = await screen.findByRole('dialog', { name: 'Confirm purchase' })

    expect(within(dialog).getByRole('button', { name: 'Confirm and pay' }).hasAttribute('disabled')).toBe(true)
    expect(within(dialog).getByText(/Top up your wallet/)).toBeTruthy()
  })

  it('swaps the From and To stations', async () => {
    const calls: Call[] = []
    stubFetch(calls)
    renderTickets()

    fireEvent.change(screen.getByRole('combobox', { name: 'From' }), { target: { value: 'khapri' } })
    fireEvent.change(screen.getByRole('combobox', { name: 'To' }), { target: { value: 'sitabuldi' } })
    await chooseJourney()
    fireEvent.click(screen.getByRole('button', { name: 'Swap stations' }))

    expect((screen.getByRole('combobox', { name: 'From' }) as HTMLSelectElement).value).toBe('sitabuldi')
    expect((screen.getByRole('combobox', { name: 'To' }) as HTMLSelectElement).value).toBe('khapri')
  })

  it('shows the refusal reason on the ticket when a refund fails', async () => {
    const calls: Call[] = []
    stubFetch(calls)
    renderTickets()

    await screen.findByRole('button', { name: 'Refund' })
    fireEvent.click(screen.getByRole('button', { name: 'Refund' }))

    expect(await screen.findByText('Refund is not possible')).toBeTruthy()
  })

  it('shows the refusal reason when the gate refuses the entry', async () => {
    const calls: Call[] = []
    stubFetch(calls)
    renderTickets()

    await screen.findByRole('button', { name: 'Enter' })
    fireEvent.click(screen.getByRole('button', { name: 'Enter' }))

    expect(await screen.findByText('Wrong station for entering')).toBeTruthy()
    const gatePost = calls.filter((c) => c.method === 'POST' && c.path === '/api/gates')
    expect(gatePost.length).toBe(1)
    expect(gatePost[0]?.body).toContain('AB12CD34')
    expect(gatePost[0]?.body).toContain('khapri')
  })

  it('buys an offer from the resale market', async () => {
    const calls: Call[] = []
    stubFetch(calls)
    renderTickets()

    const market = await screen.findByText('Resale market')
    const list = market.closest('section') as HTMLElement
    const [marketBuy] = await within(list).findAllByRole('button', { name: 'Buy' })
    fireEvent.click(marketBuy as HTMLElement)

    await waitFor(() => {
      expect(calls.filter((c) => c.method === 'POST' && c.path === '/api/offers/of1/buy').length).toBe(1)
    })
  })
})