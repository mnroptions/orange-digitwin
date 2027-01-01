import type { Metric } from './types'
import { getLine, getStation, getStationLineEntries, isSiteId } from './map-data'

/** India has one timezone, UTC+05:30 all year. */
const IST_OFFSET_H = 5.5

export const STATION_METRICS: Metric[] = ['passengers', 'power_kw']
export const SITE_METRICS: Metric[] = ['pm25', 'traffic']

const lineEndIds = new Set<string>()
for (const line of ['orange', 'aqua'] as const) {
  const stations = getLine(line)?.stations ?? []
  if (stations.length > 0) {
    lineEndIds.add(stations[0].id)
    lineEndIds.add(stations[stations.length - 1].id)
  }
}

/** Deterministic hash of a string into [0, 1). */
function hashUnit(input: string): number {
  let h = 2166136261
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h / 4294967296
}

/** Hour of the India day, as a float from 0 to 24. */
export function indiaHourFloat(at: Date): number {
  const hours = at.getTime() / 3_600_000 + IST_OFFSET_H
  return ((hours % 24) + 24) % 24
}

/** Day of the week in India, 0 = Sunday. Day 0 of the epoch was a Thursday, hence the +4 shift. */
export function indiaDayOfWeek(at: Date): number {
  const dayIndex = Math.floor((at.getTime() + 330 * 60_000) / 86_400_000)
  return (((dayIndex + 4) % 7) + 7) % 7
}

/** Morning and evening peaks, quiet night. Range roughly 0.12 to 1.02. */
export function dailyPattern(hour: number): number {
  const morning = Math.exp(-((hour - 9) ** 2) / (2 * 1.7 ** 2))
  const evening = Math.exp(-((hour - 18.5) ** 2) / (2 * 2.1 ** 2))
  return 0.12 + 0.85 * morning + 0.9 * evening
}

/** Daytime activity, high in the afternoon. Range 0.2 to 1.0. */
export function dayActivity(hour: number): number {
  return 0.2 + 0.8 * Math.exp(-((hour - 14) ** 2) / (2 * 3.5 ** 2))
}

/**
 * How much of the day the metro service is open: ramps up around 06:00 and
 * down around 22:00. ~1 through the middle of the day, ~0 in the night.
 */
export function serviceOpenness(hour: number): number {
  const rise = 1 / (1 + Math.exp(-(hour - 6) / 0.5))
  const fall = 1 / (1 + Math.exp((hour - 22) / 0.5))
  return rise * fall
}

function stationFactor(id: string): number {
  if (id === 'sitabuldi') return 1
  if (lineEndIds.has(id)) return 0.7
  return 0.4 + 0.4 * hashUnit(`station-factor|${id}`)
}

function siteFactor(id: string, metric: string): number {
  return 0.55 + 0.75 * hashUnit(`${id}|${metric}`)
}

/** The metrics of a source: stations have passengers and power_kw, sites have pm25 and traffic. */
export function metricsForSource(sourceId: string): Metric[] {
  if (getStation(sourceId)) return STATION_METRICS
  if (isSiteId(sourceId)) return SITE_METRICS
  return []
}

/**
 * A believable simulated reading: a function of time and source, with small
 * deterministic noise per 30-minute bucket. Never random per call.
 */
export function readingValue(sourceId: string, metric: Metric, at: Date): number {
  const hour = indiaHourFloat(at)
  const dow = indiaDayOfWeek(at)
  const weekendFactor = dow === 0 || dow === 6 ? 0.85 : 1
  const bucket = Math.floor(at.getTime() / (30 * 60_000))
  const noise = 0.94 + 0.12 * hashUnit(`${sourceId}|${metric}|${bucket}`)
  const isSite = isSiteId(sourceId)
  const factor = isSite ? siteFactor(sourceId, metric) : stationFactor(sourceId)

  if (metric === 'passengers') {
    // Ridership follows the timetable: near zero outside opening hours.
    const riders = 1400 * factor * weekendFactor * (0.15 + 0.85 * dailyPattern(hour)) * noise * serviceOpenness(hour)
    // A handful of staff and security remain in the stations all night.
    const staff = Math.round(2 + 6 * hashUnit(`staff|${sourceId}`))
    return Math.max(0, Math.round(riders + staff * (1 - 0.7 * serviceOpenness(hour))))
  }
  if (metric === 'power_kw') {
    const base = 140 + 320 * factor
    return Math.round(base * (0.3 + 0.7 * dayActivity(hour)) * noise * 10) / 10
  }
  if (metric === 'pm25') {
    const night = 1.1 - 0.6 * dailyPattern(hour)
    return Math.max(3, Math.round(60 * factor * (0.45 + 0.75 * night) * noise * 10) / 10)
  }
  // traffic
  const value = 100 * factor * (0.1 + 0.9 * dailyPattern(hour)) * noise * weekendFactor
  return Math.min(100, Math.max(0, Math.round(value * 10) / 10))
}
/**
 * Simulated passenger load of a train: a fraction 0..1 of its places.
 * Deterministic per train id and time of day, so the same train always shows
 * the same load for a given moment.
 */
export function trainLoadFraction(trainId: string, at: Date): number {
  const hour = indiaHourFloat(at)
  const base = 0.25 + 0.55 * dayActivity(hour)
  const jitter = (hashUnit(`train-load|${trainId}`) - 0.5) * 0.28
  return Math.min(0.98, Math.max(0.05, base + jitter))
}
