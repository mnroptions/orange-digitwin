import { describe, expect, it } from 'vitest'
import { metricLabel, noteLabel, minuteToLabel, fmtNumber, overPercent, overLimit } from './format'

describe('metricLabel', () => {
  it('labels the known metrics', () => {
    expect(metricLabel('passengers')).toBe('Passengers')
    expect(metricLabel('power_kw')).toBe('Power')
    expect(metricLabel('pm25')).toBe('PM2.5')
    expect(metricLabel('traffic')).toBe('Traffic')
    expect(metricLabel('unknown_metric')).toBe('unknown_metric')
  })
})

describe('noteLabel', () => {
  it('labels the fixed note values', () => {
    expect(noteLabel('checked')).toBe('Checked')
    expect(noteLabel('cleared')).toBe('Cleared')
    expect(noteLabel('team_sent')).toBe('Team sent')
    expect(noteLabel('false_alarm')).toBe('False alarm')
  })
})

describe('minuteToLabel', () => {
  it('renders HH:MM for a minute of day', () => {
    expect(minuteToLabel(0)).toBe('00:00')
    expect(minuteToLabel(540)).toBe('09:00')
    expect(minuteToLabel(1439)).toBe('23:59')
  })
})

describe('fmtNumber', () => {
  it('groups thousands', () => {
    expect(fmtNumber(1234567)).toBe('1,234,567')
    expect(fmtNumber(0)).toBe('0')
  })
})
describe('overPercent', () => {
  it('reports whole percent over the limit', () => {
    expect(overPercent(900, 800)).toBe(13)
    expect(overPercent(950, 950)).toBe(0)
    expect(overPercent(800, 950)).toBe(0)
    expect(overPercent(1437, 950)).toBe(51)
  })
  it('guards a non-positive limit', () => {
    expect(overPercent(100, 0)).toBe(0)
  })
})

describe('overLimit', () => {
  it('keeps items above the threshold, highest first, skipping nulls', () => {
    const result = overLimit(
      [
        { name: 'Sitabuldi', value: 1437 },
        { name: 'Khapri', value: 1002 },
        { name: 'Bhora', value: 800 },
        { name: 'Wadi', value: null },
        { name: 'Itwari', value: 1200 },
      ],
      950,
    )
    expect(result.map((i) => i.name)).toEqual(['Sitabuldi', 'Itwari', 'Khapri'])
    expect(result[0]?.value).toBe(1437)
  })
  it('returns an empty list when nothing is over', () => {
    expect(overLimit([{ name: 'A', value: 10 }], 20)).toEqual([])
  })
})
