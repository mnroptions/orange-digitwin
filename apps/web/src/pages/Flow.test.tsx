// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { getStations } from '@twin/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../auth'
import { FLOW_MAP_LABEL } from '../components/flow/FlowCanvas'
import { Flow } from './Flow'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  // Cookies survive tests in the same file, so clear the sign-in marker to be sure
  // the next test starts anonymous instead of inheriting this one's cookie.
  document.cookie = 'auth_mark=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT'
})

const flow = {
  stations: [
    { id: 'khapri', entries: 120, exits: 80 },
    { id: 'sitabuldi', entries: 90, exits: 110 },
  ],
  pairs: [
    { from: 'khapri', to: 'sitabuldi', count: 60 },
    { from: 'sitabuldi', to: 'khapri', count: 30 },
  ],
  trains: [{ trainId: 'orange-up-1800', line: 'orange', departs: '2026-12-31T10:00:00.000Z', sold: 40, places: 100 }],
  byHour: [{ hour: 10, count: 60 }],
}
const revenue = {
  total: 1200,
  sold: 40,
  refunded: 30,
  byStation: [{ id: 'khapri', amount: 900, sold: 30 }],
  byTrain: [{ trainId: 'orange-up-1800', line: 'orange', departs: '2026-12-31T10:00:00.000Z', sold: 40, places: 100 }],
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
    if (path.startsWith('/api/flow')) {
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(flow) })
    }
    if (path.startsWith('/api/revenue')) {
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(revenue) })
    }
    return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({ error: 'Not found' }) })
  })
}

function renderFlow() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/flow']}>
        <AuthProvider>
          <Flow />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('flow page', () => {
  it('draws the map and pauses the animation on request, for a passenger', async () => {
    const calls: Call[] = []
    stubFetch(calls, 'passenger')
    renderFlow()

    const map = await screen.findByRole('img', { name: /passenger flow between stations/i })
    expect(map.tagName.toLowerCase()).toBe('canvas')
    expect(calls.some((c) => c.path.startsWith('/api/revenue'))).toBe(false)
    expect(screen.getByText('The full list of every departure is for operators and super admins.')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Freeze dots' }))
    await waitFor(() => {
      expect(screen.getByRole('img', { name: /passenger flow between stations/i }).getAttribute('class')).toContain('flow-paused')
    })
    expect(screen.getByRole('button', { name: 'Resume dots' })).toBeTruthy()
  })

  it('refetches the flow when the time window changes', async () => {
    const calls: Call[] = []
    stubFetch(calls, 'passenger')
    renderFlow()

    await screen.findByRole('img', { name: /passenger flow between stations/i })
    fireEvent.change(screen.getByRole('combobox', { name: 'Time window' }), { target: { value: '48' } })

    await waitFor(() => {
      // The page also carries the selected hour of the day, so match on the window.
      expect(calls.some((c) => c.path.startsWith('/api/flow?hours=48'))).toBe(true)
    })
  })

  it('shows load per train for an operator', async () => {
    const calls: Call[] = []
    stubFetch(calls, 'operator')
    renderFlow()

    await screen.findByRole('button', { name: 'Freeze dots' })
    expect(screen.queryByText('The full list of every departure is for operators and super admins.')).toBeNull()
    // The table names each departure by line and direction, not the raw train id.
    expect(await screen.findByText('Orange ↑')).toBeTruthy()
    expect(await screen.findByText('40 / 100')).toBeTruthy()
    await waitFor(() => {
      expect(calls.some((c) => c.path === '/api/revenue?hours=24')).toBe(true)
    })
  })

  it('switches to the diagram view with pairs and the station table', async () => {
    const calls: Call[] = []
    stubFetch(calls, 'passenger')
    renderFlow()

    await screen.findByRole('img', { name: /passenger flow between stations/i })
    fireEvent.click(screen.getByRole('button', { name: 'Diagram' }))

    expect(await screen.findByText('Khapri → Sitabuldi')).toBeTruthy()
    expect(screen.getByText('Entries and exits per station')).toBeTruthy()
    expect(screen.getByText('60 travellers')).toBeTruthy()
  })
})

// The label lives on FlowCanvas; the point of the tests below is that the map is
// drawn before and beyond the first answer, not the exact wording of the label.
const MAP_LABEL = FLOW_MAP_LABEL

describe('the passenger flow page', () => {
  it('draws the map before the first answer arrives', () => {
    // A promise that never settles keeps the query pending.
    vi.stubGlobal('fetch', () => new Promise(() => undefined))
    renderFlow()
    expect(screen.getByRole('img', { name: MAP_LABEL })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows entries and exits figures for every station', async () => {
    const [a, b] = getStations()
    const payload = {
      stations: [
        { id: a.id, entries: 120, exits: 80 },
        { id: b.id, entries: 40, exits: 10 },
      ],
      pairs: [{ from: a.id, to: b.id, count: 30 }],
      trains: [],
      byHour: Array.from({ length: 24 }, (_, hour) => ({ hour, count: hour === 8 ? 30 : 0 })),
    }
    vi.stubGlobal('fetch', () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(payload) }))
    renderFlow()

    // The header of the figures column, the per-station numbers and their totals.
    await screen.findByRole('columnheader', { name: 'Entries' })
    expect(screen.getAllByText('120')).toHaveLength(1)
    expect(screen.getAllByText('160')).toHaveLength(1)
    expect(screen.getAllByText('90')).toHaveLength(1)
    expect(screen.getByRole('img', { name: MAP_LABEL })).toBeTruthy()
  })

  it('draws the map and names the busiest station with many pairs', async () => {
    const stations = getStations()
    const payload = {
      stations: stations.map((s, i) => ({ id: s.id, entries: i + 1, exits: 0 })),
      pairs: stations.map((s, i) => {
        const other = stations[(i + 1) % stations.length]
        return { from: s.id, to: other.id, count: i + 1 }
      }),
      trains: [],
      byHour: Array.from({ length: 24 }, (_, hour) => ({ hour, count: 1 })),
    }
    vi.stubGlobal('fetch', () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(payload) }))
    renderFlow()

    // Every pair is drawn as travelling dots; the summary counts them all.
    await screen.findByText(/busiest /)
    expect(screen.getByRole('img', { name: MAP_LABEL })).toBeTruthy()
    expect(screen.getAllByText(/passages at \d\d:\d\d/).length).toBeGreaterThan(0)
  })
})