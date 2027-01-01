import { describe, expect, it } from 'vitest'
import { formatIndiaTime, formatIndiaDate, formatIndiaDateTime, instantAtIndiaMinute, indiaMinuteOfDay } from './time'

describe('formatIndiaTime', () => {
  it('renders the time of day in IST', () => {
    // 03:30Z + 05:30 = 09:00 IST.
    expect(formatIndiaTime('2026-12-30T03:30:00Z')).toBe('09:00')
    // 18:30Z + 05:30 = next day 00:00 IST.
    expect(formatIndiaTime('2026-12-30T18:30:00Z')).toBe('00:00')
    const moment = new Date(Date.UTC(2026, 11, 30, 4, 5))
    expect(formatIndiaTime(moment)).toBe('09:35')
  })
})

describe('formatIndiaDate', () => {
  it('renders the day in IST', () => {
    expect(formatIndiaDate('2026-12-30T05:00:00Z')).toBe('30 Dec')
    // 18:30Z is already the next day in India.
    expect(formatIndiaDate('2026-12-30T18:30:00Z')).toBe('31 Dec')
  })
})

describe('formatIndiaDateTime', () => {
  it('renders day and time in IST', () => {
    expect(formatIndiaDateTime('2026-12-30T04:00:00Z')).toBe('30 Dec, 09:30')
    expect(formatIndiaDateTime('2026-12-30T18:30:00Z')).toBe('31 Dec, 00:00')
  })
})

describe('instantAtIndiaMinute', () => {
  it('anchors minute 0 at India midnight', () => {
    const anchor = new Date('2026-12-30T04:00:00Z')
    expect(instantAtIndiaMinute(anchor, 0).toISOString()).toBe('2026-12-29T18:30:00.000Z')
    expect(instantAtIndiaMinute(anchor, 540).toISOString()).toBe('2026-12-30T03:30:00.000Z')
  })
})

describe('indiaMinuteOfDay', () => {
  it('counts minutes since India midnight', () => {
    expect(indiaMinuteOfDay(new Date('2026-12-29T18:30:00Z'))).toBe(0)
    expect(indiaMinuteOfDay(new Date('2026-12-30T04:00:00Z'))).toBe(570)
    expect(indiaMinuteOfDay(new Date('2026-12-30T18:29:00Z'))).toBe(1439)
  })
})