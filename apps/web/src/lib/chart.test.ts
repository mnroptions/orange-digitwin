import { describe, expect, it } from 'vitest'
import { chartSummaryText, trendDelta } from './chart'
import type { ApiReadingPoint } from './api'

const points: ApiReadingPoint[] = [
  // 00:00Z, 03:30Z, 05:00Z and 16:00Z are 05:30, 09:00, 10:30 and 21:30 India time.
  { t: '2026-12-30T00:00:00.000Z', v: 100 },
  { t: '2026-12-30T03:30:00.000Z', v: 250 },
  { t: '2026-12-30T05:00:00.000Z', v: 50 },
  { t: '2026-12-30T16:00:00.000Z', v: 200 },
]

describe('chartSummaryText', () => {
  it('describes count, average, lowest, highest and latest with their moments', () => {
    const text = chartSummaryText(points, { label: 'Passengers at Sitabuldi', rangeLabel: 'last 24 hours', unit: 'passengers' })
    expect(text).toBe(
      'Passengers at Sitabuldi, last 24 hours: 4 readings, average 150 passengers, ' +
        'lowest 50 passengers at 10:30, highest 250 passengers at 09:00, latest 200 passengers at 21:30.',
    )
  })

  it('works without a unit', () => {
    const text = chartSummaryText(points, { label: 'Traffic', rangeLabel: 'last 7 days' })
    expect(text).toContain('average 150,')
    expect(text).toContain('lowest 50 at 10:30')
    expect(text).not.toContain('undefined')
  })

  it('names moments by day when the range spans days', () => {
    const text = chartSummaryText(points, {
      label: 'Passengers at Sitabuldi',
      rangeLabel: 'last 7 days',
      unit: 'passengers',
      timeFormat: 'date',
    })
    expect(text).toContain('lowest 50 passengers at 30 Dec')
    expect(text).toContain('latest 200 passengers at 30 Dec')
  })

  it('handles a single point and rounds to one decimal', () => {
    const text = chartSummaryText([{ t: '2026-12-30T05:00:00.000Z', v: 33.333 }], {
      label: 'Power',
      rangeLabel: 'last 24 hours',
      unit: 'kW',
    })
    expect(text).toBe('Power, last 24 hours: 1 readings, average 33.3 kW, lowest 33.3 kW at 10:30, highest 33.3 kW at 10:30, latest 33.3 kW at 10:30.')
  })

  it('formats thousands with separators', () => {
    const text = chartSummaryText([{ t: '2026-12-30T05:00:00.000Z', v: 1234.56 }], {
      label: 'Passengers',
      rangeLabel: 'last 24 hours',
      unit: 'passengers',
    })
    expect(text).toContain('average 1,234.6 passengers')
  })

  it('says no readings for an empty series', () => {
    expect(chartSummaryText([], { label: 'Passengers', rangeLabel: 'last 24 hours' })).toBe('Passengers, last 24 hours: no readings.')
  })
})
describe('trendDelta', () => {
  it('reports the percent change from the first to the last point', () => {
    expect(trendDelta([{ t: '2026-12-30T00:00:00.000Z', v: 100 }, { t: '2026-12-30T01:00:00.000Z', v: 125 }])).toBe(25)
    expect(trendDelta([{ t: '2026-12-30T00:00:00.000Z', v: 100 }, { t: '2026-12-30T01:00:00.000Z', v: 80 }])).toBe(-20)
    expect(trendDelta([{ t: '2026-12-30T00:00:00.000Z', v: 100 }, { t: '2026-12-30T01:00:00.000Z', v: 100 }])).toBe(0)
  })
  it('returns null when there is not enough data to compare', () => {
    expect(trendDelta([])).toBeNull()
    expect(trendDelta([{ t: '2026-12-30T00:00:00.000Z', v: 5 }])).toBeNull()
    expect(trendDelta([{ t: '2026-12-30T00:00:00.000Z', v: 0 }, { t: '2026-12-30T01:00:00.000Z', v: 5 }])).toBeNull()
  })
})
