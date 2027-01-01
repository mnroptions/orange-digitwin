import { describe, expect, it } from 'vitest'
import {
  dailyPattern,
  indiaDayOfWeek,
  indiaHourFloat,
  metricsForSource,
  readingValue,
} from './sim-values'
import { getSites, getStations } from './map-data'

describe('sim values', () => {
  it('peaks in the morning and evening, quiet at night', () => {
    expect(dailyPattern(9)).toBeGreaterThan(dailyPattern(3))
    expect(dailyPattern(18.5)).toBeGreaterThan(dailyPattern(3))
    expect(dailyPattern(9)).toBeGreaterThan(0.9)
    expect(dailyPattern(3)).toBeLessThan(0.3)
  })

  it('is deterministic for the same source, metric and time', () => {
    const at = new Date('2026-06-15T03:30:00Z')
    expect(readingValue('sitabuldi', 'passengers', at)).toBe(readingValue('sitabuldi', 'passengers', at))
    expect(readingValue('site-dharampeth', 'pm25', at)).toBe(readingValue('site-dharampeth', 'pm25', at))
  })

  it('follows the daily pattern: busy peak, quiet night', () => {
    const peak = readingValue('sitabuldi', 'passengers', new Date('2026-06-15T03:30:00Z')) // 09:00 IST
    const night = readingValue('sitabuldi', 'passengers', new Date('2026-06-14T21:30:00Z')) // 03:00 IST
    expect(peak).toBeGreaterThan(night * 2)
  })

  it('keeps values inside their ranges', () => {
    const sources = [...getStations().map((s) => s.id), ...getSites().map((s) => s.id)]
    for (const sourceId of sources) {
      for (const metric of metricsForSource(sourceId)) {
        for (const hour of [1, 6, 9, 14, 18, 22]) {
          const at = new Date(Date.UTC(2026, 5, 15, hour - 5, 30))
          const value = readingValue(sourceId, metric, at)
          expect(Number.isFinite(value)).toBe(true)
          expect(value).toBeGreaterThanOrEqual(0)
          if (metric === 'traffic') expect(value).toBeLessThanOrEqual(100)
          if (metric === 'pm25') expect(value).toBeGreaterThanOrEqual(3)
        }
      }
    }
  })

  it('leaves only a few people in the stations while the service is closed', () => {
    const totalAt = (iso: string) =>
      getStations().reduce((sum, station) => sum + readingValue(station.id, 'passengers', new Date(iso)), 0)
    const night = totalAt('2026-06-14T22:30:00Z') // 04:00 IST
    const peak = totalAt('2026-06-15T03:30:00Z') // 09:00 IST
    expect(night).toBeLessThan(1000)
    expect(night * 20).toBeLessThan(peak)
  })

  it('knows the metrics of each source kind', () => {
    expect(metricsForSource('sitabuldi')).toEqual(['passengers', 'power_kw'])
    expect(metricsForSource('site-dharampeth')).toEqual(['pm25', 'traffic'])
    expect(metricsForSource('nope')).toEqual([])
  })

  it('converts India time', () => {
    // 2026-01-04 is a Sunday; 12:00 India time = 06:30Z.
    const at = new Date('2026-01-04T06:30:00Z')
    expect(indiaHourFloat(at)).toBe(12)
    expect(indiaDayOfWeek(at)).toBe(0)
    expect(indiaDayOfWeek(new Date('2026-01-05T06:30:00Z'))).toBe(1)
  })
})