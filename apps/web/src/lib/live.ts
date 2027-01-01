import type { QueryClient } from '@tanstack/react-query'
import type { ApiSite, ApiStation } from './api'

/** One measured value inside a live snapshot. */
export interface LiveReading {
  sourceId: string
  metric: string
  value: number
}

/** One `readings` event from /api/live. */
export interface LiveReadings {
  at: string
  values: LiveReading[]
}

export interface LiveFeedHandlers {
  onReadings?: (readings: LiveReadings) => void
  onAlert?: () => void
}

/** Reconnect delay: doubles from 1s up to 30s, and resets on every successful open. */
const MIN_RECONNECT_MS = 1_000
const MAX_RECONNECT_MS = 30_000

/**
 * Opens the server-sent event stream at /api/live. When the connection drops the
 * feed reconnects by itself with an exponential backoff (1s, 2s, 4s … up to 30s).
 * Returns a function that closes the feed for good.
 */
export function connectLiveFeed(handlers: LiveFeedHandlers): () => void {
  // Environments without EventSource (very old browsers, some test setups) simply get no feed.
  if (typeof EventSource !== 'function') return () => {}
  let source: EventSource | null = null
  let closed = false
  let attempt = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  const connect = (): void => {
    if (closed) return
    source = new EventSource('/api/live')
    source.addEventListener('open', () => {
      attempt = 0
    })
    source.addEventListener('readings', (event) => {
      try {
        const readings = JSON.parse((event as MessageEvent<string>).data) as LiveReadings
        if (Array.isArray(readings.values)) handlers.onReadings?.(readings)
      } catch {
        // Malformed payload: ignore it, the next snapshot follows within 15s.
      }
    })
    source.addEventListener('alert', () => {
      handlers.onAlert?.()
    })
    source.addEventListener('error', () => {
      // Take the reconnect into our own hands so the backoff is predictable.
      source?.close()
      source = null
      if (closed) return
      const delay = Math.min(MAX_RECONNECT_MS, MIN_RECONNECT_MS * 2 ** attempt)
      attempt += 1
      timer = setTimeout(connect, delay)
    })
  }

  connect()

  return () => {
    closed = true
    if (timer !== undefined) clearTimeout(timer)
    source?.close()
    source = null
  }
}

function patchStation(station: ApiStation, bySource: Map<string, Map<string, number>>): ApiStation {
  const metrics = bySource.get(station.id)
  if (metrics === undefined) return station
  return {
    ...station,
    passengers: metrics.get('passengers') ?? station.passengers,
    power_kw: metrics.get('power_kw') ?? station.power_kw,
  }
}

/**
 * Writes the latest readings into the cached query data, so every page reading
 * ['stations'], ['sites'] or ['station', id] shows fresh values without a refetch.
 * Queries that are not cached yet are skipped; their first fetch brings the same data.
 */
export function applyLiveReadings(client: QueryClient, readings: LiveReadings): void {
  if (!Array.isArray(readings.values)) return
  const bySource = new Map<string, Map<string, number>>()
  for (const reading of readings.values) {
    let metrics = bySource.get(reading.sourceId)
    if (metrics === undefined) {
      metrics = new Map<string, number>()
      bySource.set(reading.sourceId, metrics)
    }
    metrics.set(reading.metric, reading.value)
  }

  const stations = client.getQueryData<{ stations: ApiStation[] }>(['stations'])
  if (stations !== undefined) {
    client.setQueryData(['stations'], { stations: stations.stations.map((s) => patchStation(s, bySource)) })
  }

  const sites = client.getQueryData<{ sites: ApiSite[] }>(['sites'])
  if (sites !== undefined) {
    client.setQueryData(['sites'], {
      sites: sites.sites.map((site) => {
        const metrics = bySource.get(site.id)
        if (metrics === undefined) return site
        return { ...site, pm25: metrics.get('pm25') ?? site.pm25, traffic: metrics.get('traffic') ?? site.traffic }
      }),
    })
  }

  for (const query of client.getQueryCache().findAll({ queryKey: ['station'] })) {
    const data = query.state.data as { station: ApiStation } | undefined
    if (data === undefined) continue
    client.setQueryData(query.queryKey, { ...data, station: patchStation(data.station, bySource) })
  }
}