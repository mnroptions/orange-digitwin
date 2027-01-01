// @vitest-environment jsdom
import { QueryClient } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyLiveReadings, connectLiveFeed } from './live'

class FakeEventSource {
  static instances: FakeEventSource[] = []
  url: string
  closed = false
  listeners = new Map<string, ((ev: { data?: string }) => void)[]>()
  constructor(url: string) {
    this.url = url
    FakeEventSource.instances.push(this)
  }
  addEventListener(type: string, listener: (ev: { data?: string }) => void) {
    const list = this.listeners.get(type) ?? []
    list.push(listener)
    this.listeners.set(type, list)
  }
  close() {
    this.closed = true
  }
  emit(type: string, data?: string) {
    for (const listener of this.listeners.get(type) ?? []) listener({ data })
  }
}

afterEach(() => {
  FakeEventSource.instances = []
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('connectLiveFeed', () => {
  it('connects to /api/live and forwards parsed readings', () => {
    vi.stubGlobal('EventSource', FakeEventSource)
    const received: { at: string; values: { sourceId: string; metric: string; value: number }[] }[] = []
    const close = connectLiveFeed({ onReadings: (r) => received.push(r) })
    expect(FakeEventSource.instances.length).toBe(1)
    expect(FakeEventSource.instances[0].url).toBe('/api/live')
    FakeEventSource.instances[0].emit(
      'readings',
      JSON.stringify({ at: '2026-12-30T09:00:00.000Z', values: [{ sourceId: 'khapri', metric: 'passengers', value: 12 }] }),
    )
    expect(received.length).toBe(1)
    expect(received[0].values[0].sourceId).toBe('khapri')
    close()
    expect(FakeEventSource.instances[0].closed).toBe(true)
  })

  it('ignores malformed readings payloads', () => {
    vi.stubGlobal('EventSource', FakeEventSource)
    let count = 0
    connectLiveFeed({ onReadings: () => (count += 1) })
    expect(() => FakeEventSource.instances[0].emit('readings', 'not json')).not.toThrow()
    expect(count).toBe(0)
  })

  it('reconnects with exponential backoff, resetting after a successful open', () => {
    vi.useFakeTimers()
    vi.stubGlobal('EventSource', FakeEventSource)
    connectLiveFeed({})
    const first = FakeEventSource.instances[0]
    first.emit('open', '')
    first.emit('error', '')
    expect(first.closed).toBe(true)
    // No immediate reconnect.
    expect(FakeEventSource.instances.length).toBe(1)
    vi.advanceTimersByTime(999)
    expect(FakeEventSource.instances.length).toBe(1)
    vi.advanceTimersByTime(1)
    expect(FakeEventSource.instances.length).toBe(2)
    // Second failure: 2 second delay.
    FakeEventSource.instances[1].emit('error', '')
    vi.advanceTimersByTime(1999)
    expect(FakeEventSource.instances.length).toBe(2)
    vi.advanceTimersByTime(1)
    expect(FakeEventSource.instances.length).toBe(3)
    // A successful open resets the backoff to 1 second.
    FakeEventSource.instances[2].emit('open', '')
    FakeEventSource.instances[2].emit('error', '')
    vi.advanceTimersByTime(999)
    expect(FakeEventSource.instances.length).toBe(3)
    vi.advanceTimersByTime(1)
    expect(FakeEventSource.instances.length).toBe(4)
  })

  it('close() stops the reconnect loop', () => {
    vi.useFakeTimers()
    vi.stubGlobal('EventSource', FakeEventSource)
    const close = connectLiveFeed({})
    FakeEventSource.instances[0].emit('error', '')
    close()
    vi.advanceTimersByTime(60_000)
    expect(FakeEventSource.instances.length).toBe(1)
  })

  it('returns a noop when EventSource is unavailable', () => {
    vi.stubGlobal('EventSource', undefined)
    const close = connectLiveFeed({})
    expect(() => close()).not.toThrow()
    expect(FakeEventSource.instances.length).toBe(0)
  })
})

describe('applyLiveReadings', () => {
  it('patches cached stations, sites and station detail data', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const khapri = { id: 'khapri', name: 'Khapri', nameMr: 'खपरी', lines: ['orange'], x: 10, y: 10, interchange: false, passengers: 100, power_kw: 50 }
    client.setQueryData(['stations'], {
      stations: [
        khapri,
        { id: 'sitabuldi', name: 'Sitabuldi', nameMr: 'सिताबुलदी', lines: ['orange', 'aqua'], x: 20, y: 20, interchange: true, passengers: null, power_kw: null },
      ],
    })
    client.setQueryData(['sites'], {
      sites: [{ id: 'site-gandhi-bagh', name: 'Gandhi Bagh', x: 30, y: 30, pm25: null, traffic: null }],
    })
    client.setQueryData(['station', 'khapri'], { station: khapri, departures: [] })

    applyLiveReadings(client, {
      at: '2026-12-30T09:00:00.000Z',
      values: [
        { sourceId: 'khapri', metric: 'passengers', value: 777 },
        { sourceId: 'khapri', metric: 'power_kw', value: 88 },
        { sourceId: 'sitabuldi', metric: 'passengers', value: 500 },
        { sourceId: 'site-gandhi-bagh', metric: 'pm25', value: 42 },
        { sourceId: 'site-gandhi-bagh', metric: 'traffic', value: 61 },
        { sourceId: 'unknown-source', metric: 'passengers', value: 9 },
      ],
    })

    const stations = client.getQueryData<{ stations: { id: string; passengers: number | null; power_kw: number | null }[] }>(['stations'])?.stations
    expect(stations?.find((s) => s.id === 'khapri')?.passengers).toBe(777)
    expect(stations?.find((s) => s.id === 'khapri')?.power_kw).toBe(88)
    expect(stations?.find((s) => s.id === 'sitabuldi')?.passengers).toBe(500)
    const sites = client.getQueryData<{ sites: { id: string; pm25: number | null; traffic: number | null }[] }>(['sites'])?.sites
    expect(sites?.[0].pm25).toBe(42)
    expect(sites?.[0].traffic).toBe(61)
    const detail = client.getQueryData<{ station: { id: string; passengers: number | null } }>(['station', 'khapri'])
    expect(detail?.station.passengers).toBe(777)
  })

  it('does nothing when the caches are empty', () => {
    const client = new QueryClient()
    expect(() =>
      applyLiveReadings(client, { at: '2026-12-30T09:00:00.000Z', values: [{ sourceId: 'khapri', metric: 'passengers', value: 1 }] }),
    ).not.toThrow()
  })
})