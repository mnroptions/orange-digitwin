// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getStations } from '@twin/shared'
import { AuthProvider } from '../../auth'
import { City3D } from './City3D'

// The 3D app module is replaced so no real WebGL renderer is ever created.
const mockState = vi.hoisted(() => ({
  shouldThrow: false,
  zoomSpy: null as null | ((factor: number) => void),
}))

vi.mock('./app', () => ({
  createCityApp: () => {
    if (mockState.shouldThrow) throw new Error('renderer failed')
    return {
      refresh: () => {},
      zoomBy: mockState.zoomSpy ?? (() => {}),
      setFollow: () => {},
      flyTo: () => {},
      resetView: () => {},
      dispose: () => {},
    }
  },
}))

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function stubApi(): void {
  vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => number) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number,
  )
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
  vi.stubGlobal('fetch', (path: string) => {
    if (path === '/api/stations') {
      const stations = getStations().map(s => ({
        id: s.id,
        name: s.name,
        nameMr: s.nameMr,
        lines: s.lines,
        x: s.x,
        y: s.y,
        interchange: s.interchange,
        passengers: 500,
        power_kw: 220,
      }))
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ stations }),
      })
    }
    if (path === '/api/settings') {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ settings: { passengersHigh: 500, powerHigh: 300, pm25High: 75, trafficHigh: 400, ticketsPerTrain: 150 } }),
      })
    }
    if (path === '/api/auth/me') {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ user: { username: 'demoadmin', role: 'operator' } }),
      })
    }
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) })
  })
}

function stubCanvasContext(value: unknown): void {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    (() => value) as unknown as typeof HTMLCanvasElement.prototype.getContext,
  )
}

function renderCity(atParam: string | null) {
  // The city's live queries are signed-in only, so the test renders as demoadmin.
  document.cookie = 'auth_mark=1'
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchInterval: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AuthProvider>
          <City3D atParam={atParam} />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('City3D without WebGL', () => {
  it('shows the 2D map with an explanation when WebGL is missing', async () => {
    stubApi()
    stubCanvasContext(null)
    renderCity('2026-12-30T09:00:00+05:30')
    expect(screen.getByText('3D is not available on this device.')).toBeTruthy()
    // The 2D map takes over once its stations data arrives.
    await screen.findByTestId('twin-map')
    const wrapper = screen.getByTestId('city-3d')
    // Train count syncs for the requested moment.
    await waitFor(() => {
      expect(wrapper.getAttribute('data-trains')).toBe('16')
    })
    // No 3D-only time slider in the fallback.
    expect(document.getElementById('city-time-slider')).toBeNull()
  })

  it('falls back when creating the renderer fails', async () => {
    stubApi()
    stubCanvasContext({})
    mockState.shouldThrow = true
    renderCity('2026-12-30T09:00:00+05:30')
    expect(await screen.findByText('3D is not available on this device.')).toBeTruthy()
    await screen.findByTestId('twin-map')
    mockState.shouldThrow = false
  })
})

describe('City3D with WebGL', () => {
  it('renders the 3D controls and forwards zoom clicks', async () => {
    stubApi()
    stubCanvasContext({})
    mockState.zoomSpy = vi.fn()
    renderCity('2026-12-30T09:00:00+05:30')
    const zoomIn = await screen.findByRole('button', { name: /Zoom in/ })
    expect(screen.queryByText('3D is not available on this device.')).toBeNull()
    expect(screen.getByLabelText('Time')).toBeTruthy()
    fireEvent.click(zoomIn)
    expect(mockState.zoomSpy).toHaveBeenCalledWith(1 / 1.3)
    mockState.zoomSpy = null
  })

  it('offers to jump to 09:00 when the requested moment is outside service', async () => {
    stubApi()
    stubCanvasContext({})
    renderCity('2026-12-30T23:00:00+05:30')
    expect(await screen.findByText(/The service is closed/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show 09:00' }))
    expect((screen.getByLabelText('Time') as HTMLInputElement).value).toBe('540')
    await waitFor(() => {
      expect(screen.getByTestId('city-3d').getAttribute('data-trains')).toBe('16')
    })
  })

  it('replays 09:00 at night without a requested moment', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-31T23:30:00+05:30'))
    stubApi()
    stubCanvasContext({})
    renderCity(null)
    expect(screen.getByTestId('replay-chip').textContent).toContain('Replay of 09:00')
    expect((screen.getByLabelText('Time') as HTMLInputElement).value).toBe('540')
    // The initial sync already reports the replayed 09:00 fleet.
    await waitFor(() => {
      expect(screen.getByTestId('city-3d').getAttribute('data-trains')).toBe('16')
    }, { timeout: 3000 })
    // Going live ends the replay; at this hour the service is closed.
    fireEvent.click(screen.getAllByRole('button', { name: 'Live' })[0])
    expect(screen.queryByTestId('replay-chip')).toBeNull()
    expect(await screen.findByText(/The service is closed/)).toBeTruthy()
  })

  it('follows the requested moment even at night', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-31T23:30:00+05:30'))
    stubApi()
    stubCanvasContext({})
    renderCity('2026-12-30T23:00:00+05:30')
    expect(screen.queryByTestId('replay-chip')).toBeNull()
    expect((screen.getByLabelText('Time') as HTMLInputElement).value).toBe('1380')
    expect(await screen.findByText(/The service is closed/)).toBeTruthy()
  })
})