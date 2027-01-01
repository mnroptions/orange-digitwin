import { describe, expect, it } from 'vitest'
import { getSites, getStations, readingValue } from '@twin/shared'
import { allSeries, missedReadingTimes, readingTimesFor, readingsFor } from './readings'

describe('simulator readings', () => {
  it('covers every station and site metric exactly once', () => {
    const series = allSeries()
    const expected = getStations().length * 2 + getSites().length * 2
    expect(series.length).toBe(expected)
    expect(series.length).toBe(37 * 2 + 12 * 2)

    const seen = new Set<string>()
    for (const { sourceId, metric } of series) {
      const key = `${sourceId}|${metric}`
      expect(seen.has(key)).toBe(false)
      seen.add(key)
    }
  })

  it('produces one value per series, matching the shared value function', () => {
    const at = new Date('2026-06-15T09:05:00Z')
    const rows = readingsFor(at)
    expect(rows.length).toBe(allSeries().length)
    for (const row of rows) {
      expect(row.value).toBe(readingValue(row.sourceId, row.metric, at))
      expect(Number.isFinite(row.value)).toBe(true)
    }
  })

  it('fills every missed grid interval when the database was away', () => {
    // Grid of 10s starting at t=0: from 15s to 35s the missed ticks are 20s and 30s.
    expect(missedReadingTimes(15_000, 35_000, 10_000, 100)).toEqual([20_000, 30_000])
    // Nothing missed when the last tick was exactly on the grid.
    expect(missedReadingTimes(20_000, 30_000, 10_000, 100)).toEqual([])
  })

  it('caps the backfill and returns nothing for empty ranges', () => {
    expect(missedReadingTimes(0, 100_000, 10_000, 3)).toEqual([10_000, 20_000, 30_000])
    expect(missedReadingTimes(30_000, 30_000, 10_000, 10)).toEqual([])
    expect(missedReadingTimes(40_000, 30_000, 10_000, 10)).toEqual([])
    expect(missedReadingTimes(0, 30_000, 0, 10)).toEqual([])
    expect(missedReadingTimes(0, 30_000, -1, 10)).toEqual([])
  })

  it('writes every grid point a tick covers, exactly once', () => {
    // A tick at 25s on a 10s grid, last write at 0s: the points are 10s and 20s.
    expect(readingTimesFor(0, 25_000, 10_000, 100)).toEqual([10_000, 20_000])
    // A tick exactly on a grid boundary includes that point.
    expect(readingTimesFor(10_000, 20_000, 10_000, 100)).toEqual([20_000])
    // A tick inside the same grid cell as the last write writes nothing (no duplicates).
    expect(readingTimesFor(10_000, 19_999, 10_000, 100)).toEqual([])
    // A long gap is backfilled, capped at maxCount.
    expect(readingTimesFor(0, 55_000, 10_000, 3)).toEqual([10_000, 20_000, 30_000])
    // A non-positive interval writes nothing.
    expect(readingTimesFor(0, 25_000, 0, 100)).toEqual([])
    expect(readingTimesFor(0, 25_000, -1, 100)).toEqual([])
  })
})