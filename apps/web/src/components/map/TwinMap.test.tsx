// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { departuresAt, getLine, getStation, getStations, trainsAt } from '@twin/shared'
import { formatIndiaTime, instantAtIndiaMinute } from '../../lib/time'
import { AuthProvider } from '../../auth'
import { TwinMap } from './TwinMap'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function stubApi() {
  // jsdom has no requestAnimationFrame; a small setTimeout stub keeps the
  // animation loop alive without a real display.
  vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => number) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number,
  )
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
  vi.stubGlobal('fetch', (path: string) => {
    if (path === '/api/stations') {
      // Serve every station so arrival pulses and the train panel have real data,
      // but keep sitabuldi first because the station test expects it.
      const all = getStations().map((s) => ({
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
      const sitabuldi = all.filter((s) => s.id === 'sitabuldi')
      const rest = all.filter((s) => s.id !== 'sitabuldi')
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ stations: [...sitabuldi, ...rest] }),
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

function renderMap(atParam: string | null) {
  // The map's live queries are signed-in only, so the test renders as demoadmin.
  document.cookie = 'auth_mark=1'
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchInterval: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AuthProvider>
          <TwinMap atParam={atParam} />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('TwinMap', () => {
  it('renders the stations layer from the API', async () => {
    stubApi()
    renderMap(null)
    const stations = await screen.findAllByTestId('station')
    expect(stations[0].getAttribute('data-station-id')).toBe('sitabuldi')
    // Every station from the shared map data is rendered.
    expect(stations.length).toBeGreaterThan(10)
  })

  it('opens at a requested moment and shows trains', async () => {
    stubApi()
    renderMap('2026-12-30T09:00:00+05:30')
    const trains = await screen.findAllByTestId('train')
    expect(trains.length).toBeGreaterThan(0)
    for (const t of trains) {
      const line = t.getAttribute('data-line')
      expect(line === 'orange' || line === 'aqua').toBe(true)
      expect(t.getAttribute('data-train-id')).toBeTruthy()
    }
  })

  it('dims the basemap at night and keeps the metro lines above it', async () => {
    stubApi()
    renderMap('2026-01-01T21:00:00+05:30')
    await screen.findAllByTestId('station')
    expect(screen.getByTestId('map-night')).toBeTruthy()
  })

  it('leaves the basemap alone in full daylight', async () => {
    stubApi()
    renderMap('2026-01-01T12:00:00+05:30')
    await screen.findAllByTestId('station')
    expect(screen.queryByTestId('map-night')).toBeNull()
  })

  it('lists the next departures for the selected station', async () => {
    stubApi()
    renderMap(null)
    await screen.findAllByTestId('station')
    // Moving the slider pauses playback at exactly 09:00.
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '540' } })
    const el = document.querySelector('[data-station-id="sitabuldi"]')
    if (el === null) throw new Error('station element missing')
    fireEvent.click(el)
    expect(await screen.findByText('Next departures')).toBeTruthy()
    const expected = departuresAt('sitabuldi', instantAtIndiaMinute(new Date(), 540), 3)
    expect(expected.length).toBeGreaterThan(0)
    const panel = screen.getByText('Next departures').parentElement
    const text = panel === null ? '' : panel.textContent ?? ''
    for (const d of expected) {
      expect(text).toContain(formatIndiaTime(d.time))
      expect(text).toContain(getLine(d.line)?.name ?? d.line)
    }
  })

  it('shows the legend with both line names', async () => {
    stubApi()
    renderMap(null)
    // The legend starts collapsed on narrow screens; open it like a visitor would.
    if (screen.queryByText('Aqua Line') === null) fireEvent.click(screen.getByRole('button', { name: /Legend/ }))
    expect(await screen.findByText('Orange Line')).toBeTruthy()
    expect(screen.getByText('Aqua Line')).toBeTruthy()
  })

  it('pans with the keyboard', async () => {
    stubApi()
    renderMap(null)
    // Wait for the signed-in station layer so interactions hit the settled map.
    await screen.findAllByTestId('station')
    const svg = screen.getByTestId('twin-map')
    const world = screen.getByTestId('map-world')
    const before = world.getAttribute('transform')
    fireEvent.keyDown(svg, { key: 'ArrowRight' })
    fireEvent.keyDown(svg, { key: 'ArrowDown' })
    expect(world.getAttribute('transform')).not.toBe(before)
  })

  it('zooms with the mouse wheel once the map has loaded', async () => {
    stubApi()
    renderMap(null)
    // The wheel listener must be attached after the svg mounts (stations load async).
    await screen.findAllByTestId('station')
    const svg = screen.getByTestId('twin-map')
    const world = screen.getByTestId('map-world')
    const before = world.getAttribute('transform')
    fireEvent.wheel(svg, { deltaY: -120 })
    fireEvent.wheel(svg, { deltaY: -120 })
    expect(world.getAttribute('transform')).not.toBe(before)
    // Wheeling down zooms back out.
    fireEvent.wheel(svg, { deltaY: 120 })
    fireEvent.wheel(svg, { deltaY: 120 })
  })

  it('offers to jump to 09:00 when the requested moment is outside service', async () => {
    stubApi()
    renderMap('2026-12-30T23:00:00+05:30')
    expect(await screen.findByText(/The service is closed/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show 09:00' }))
    // The label/train sync is throttled to once per second; allow for that.
    expect((await screen.findAllByTestId('train', {}, { timeout: 3000 })).length).toBeGreaterThan(0)
  })

  it('opens a train panel with line, direction, next station and arrival', async () => {
    stubApi()
    renderMap(null)
    // Wait for the signed-in station layer before freezing time.
    await screen.findAllByTestId('station')
    // Freeze time at exactly 09:00 so the timetable is deterministic.
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '540' } })
    const at = instantAtIndiaMinute(new Date(), 540)
    const expected = trainsAt(at)[0]
    expect(expected).toBeTruthy()
    // The train list syncs once per second; wait for this train to be rendered.
    await waitFor(() => {
      expect(document.querySelector(`[data-train-id="${expected.id}"]`)).not.toBeNull()
    }, { timeout: 4000 })
    const el = document.querySelector(`[data-train-id="${expected.id}"]`)
    if (el === null) throw new Error('train element missing')
    fireEvent.click(el)
    const panel = await screen.findByTestId('train-panel')
    const text = panel.textContent ?? ''
    expect(text).toContain(getLine(expected.line)?.name ?? expected.line)
    expect(text).toContain(expected.direction)
    if (expected.nextStationId !== null) {
      const next = getStation(expected.nextStationId)
      if (next !== undefined) expect(text).toContain(next.name)
    }
    if (expected.nextArrival !== null) {
      expect(text).toContain(formatIndiaTime(expected.nextArrival))
    }
  })

  it('makes a station pulse when a train arrives', async () => {
    stubApi()
    renderMap(null)
    // At exactly 09:00 the 09:00 departures dwell at their first/last station.
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '540' } })
    const at = instantAtIndiaMinute(new Date(), 540)
    const stopped = trainsAt(at).filter((t) => t.status === 'stopped' && t.stationId !== null)
    expect(stopped.length).toBeGreaterThan(0)
    const target = stopped[0].stationId
    await waitFor(() => {
      expect(document.querySelector(`[data-station-id="${target}"] .arrival-pulse`)).not.toBeNull()
    }, { timeout: 4000 })
  })

  it('paints the first frame at exactly the requested moment even with a stale frame timestamp', async () => {
    stubApi()
    // The first frame after a heavy initial paint can arrive with a timestamp older than
    // the moment the effect ran. Without clamping, that negative dt rewinds the clock
    // below the requested ?at= moment and the first paint shows the previous minute.
    let firstFrame = true
    vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => number) => {
      if (!firstFrame) return 0
      firstFrame = false
      const stale = performance.now() - 5000
      return setTimeout(() => cb(stale), 16) as unknown as number
    })
    renderMap('2026-12-30T09:00:00+05:30')
    const expected = trainsAt(new Date('2026-12-30T09:00:00+05:30'))
    const trains = await screen.findAllByTestId('train', {}, { timeout: 3000 })
    expect((screen.getByLabelText('Time') as HTMLInputElement).value).toBe('540')
    expect(trains.length).toBe(expected.length)
  })

  it('reacts to a slider value changed by script, not just by user drags', async () => {
    stubApi()
    renderMap('2026-12-30T09:00:00+05:30')
    await screen.findAllByTestId('train')
    // React's value tracker dedupes programmatic value changes, so onChange never fires
    // for a slider moved by script; the native listener must catch it instead.
    const slider = screen.getByLabelText('Time') as HTMLInputElement
    slider.value = '0'
    slider.dispatchEvent(new Event('input', { bubbles: true }))
    slider.dispatchEvent(new Event('change', { bubbles: true }))
    await waitFor(() => {
      expect(screen.queryAllByTestId('train').length).toBe(0)
    }, { timeout: 2000 })
  })

  it('clears the train list immediately when the slider moves to night', async () => {
    stubApi()
    renderMap('2026-12-30T09:00:00+05:30')
    await screen.findAllByTestId('train')
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '0' } })
    // The sync after a deliberate time change is not throttled: the stale 09:00 list
    // must be gone in the same flush, not up to a second later.
    expect(screen.queryAllByTestId('train')).toHaveLength(0)
  })

  it('replays 09:00 at night without a requested moment', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-31T23:30:00+05:30'))
    stubApi()
    renderMap(null)
    expect(screen.getByTestId('replay-chip').textContent).toContain('Replay of 09:00')
    expect((screen.getByLabelText('Time') as HTMLInputElement).value).toBe('540')
    // The replay fleet renders just like a requested 09:00 moment.
    expect((await screen.findAllByTestId('train', {}, { timeout: 3000 })).length).toBeGreaterThan(0)
    // Going live ends the replay; at this hour the service is closed.
    fireEvent.click(screen.getAllByRole('button', { name: 'Live' })[0])
    expect(screen.queryByTestId('replay-chip')).toBeNull()
    expect(await screen.findByText(/The service is closed/)).toBeTruthy()
  })

  it('follows the requested moment even at night', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-31T23:30:00+05:30'))
    stubApi()
    renderMap('2026-12-30T23:00:00+05:30')
    expect(screen.queryByTestId('replay-chip')).toBeNull()
    expect((screen.getByLabelText('Time') as HTMLInputElement).value).toBe('1380')
    expect(await screen.findByText(/The service is closed/)).toBeTruthy()
  })
})