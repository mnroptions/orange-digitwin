// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StationDetail } from './StationDetail'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const station = {
  id: 'sitabuldi',
  name: 'Sitabuldi',
  nameMr: 'सितबुलदी',
  lines: ['orange', 'aqua'],
  x: 540,
  y: 420,
  interchange: true,
  passengers: 320,
  power_kw: 88,
}

const readingPoints = [
  { t: '2026-12-30T00:00:00.000Z', v: 100 },
  { t: '2026-12-30T01:00:00.000Z', v: 250 },
  { t: '2026-12-30T02:00:00.000Z', v: 50 },
]

describe('station detail page', () => {
  it('shows the name, departures and live figures, and charts both metrics', async () => {
    const requested: string[] = []
    vi.stubGlobal('fetch', (path: string) => {
      requested.push(path)
      if (path === '/api/stations/sitabuldi') {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              station,
              departures: [{ line: 'orange', towards: 'Samta Nagar', time: '2026-12-31T05:10:00.000Z' }],
            }),
        })
      }
      if (path.startsWith('/api/readings')) {
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ points: readingPoints }) })
      }
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({ error: 'Not found' }) })
    })
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/stations/sitabuldi']}>
          <Routes>
            <Route path="/stations/:id" element={<StationDetail />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(await screen.findByText('towards Samta Nagar')).toBeTruthy()
    expect(screen.getByText('सितबुलदी · Interchange station')).toBeTruthy()
    expect(screen.getByText('320')).toBeTruthy()

    // Both charts load with the default 24-hour range and no `from` (the API default).
    await waitFor(() => expect(requested.filter((p) => p.startsWith('/api/readings')).length).toBe(2))
    for (const path of requested.filter((p) => p.startsWith('/api/readings'))) {
      expect(path).toContain('bucket=hour')
      expect(path).not.toContain('from=')
    }
    expect(requested.some((p) => p.includes('metric=passengers'))).toBe(true)
    expect(requested.some((p) => p.includes('metric=power_kw'))).toBe(true)

    // Every chart carries a screen-reader summary as its accessible name.
    const charts = screen.getAllByRole('img', { name: /average/i })
    expect(charts.length).toBe(2)
    expect(charts[0]?.getAttribute('aria-label')).toContain('Passengers at Sitabuldi, last 24 hours')
  })

  it('fetches seven full days when the range is switched to 7 days', async () => {
    const requested: string[] = []
    vi.stubGlobal('fetch', (path: string) => {
      requested.push(path)
      if (path === '/api/stations/sitabuldi') {
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ station, departures: [] }) })
      }
      if (path.startsWith('/api/readings')) {
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ points: readingPoints }) })
      }
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({ error: 'Not found' }) })
    })
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/stations/sitabuldi']}>
          <Routes>
            <Route path="/stations/:id" element={<StationDetail />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await screen.findByText('Next departures')
    fireEvent.change(screen.getByLabelText('Range'), { target: { value: '7d' } })

    await waitFor(() => {
      const sevenDay = requested.filter((p) => p.includes('bucket=day') && p.includes('from='))
      expect(sevenDay.length).toBe(2)
    })
    // Both metrics switched to daily buckets with an explicit seven-day window.
    expect(requested.some((p) => p.includes('metric=passengers') && p.includes('bucket=day'))).toBe(true)
    expect(requested.some((p) => p.includes('metric=power_kw') && p.includes('bucket=day'))).toBe(true)
  })

  it('shows a dedicated "Station not found" view with a link back to all stations', async () => {
    vi.stubGlobal('fetch', (path: string) => {
      if (path === '/api/stations/no-such-station') {
        return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({ error: 'Station not found' }) })
      }
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({ error: 'Not found' }) })
    })
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/stations/no-such-station']}>
          <Routes>
            <Route path="/stations/:id" element={<StationDetail />} />
            <Route path="/stations" element={<p>All stations list</p>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(await screen.findByRole('heading', { name: 'Station not found' })).toBeTruthy()
    const back = screen.getByRole('link', { name: /back to all stations/i })
    expect(back.getAttribute('href')).toBe('/stations')
    // No retry button and no placeholder title for a missing station.
    expect(screen.queryByText('Next departures')).toBeNull()
    expect(screen.queryByText('Station')).toBeNull()
  })
})