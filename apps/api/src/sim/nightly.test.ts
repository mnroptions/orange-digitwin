import { describe, expect, it } from 'vitest'
import { RESET_MINUTE, indiaDayKey, shouldRunNightlyReset } from './nightly'

/** A moment at `minutes` past India midnight on the given India day. */
function atIndiaMinutes(day: string, minutes: number): Date {
  const [y, m, d] = day.split('-').map(Number)
  const ist = Date.UTC(y, m - 1, d, 0, 0, 0) - 330 * 60_000
  return new Date(ist + minutes * 60_000)
}

describe('nightly reset', () => {
  it('keys the India day, not the UTC day', () => {
    // 2026-06-15T21:30Z is 03:00 IST on June 16.
    expect(indiaDayKey(new Date('2026-06-15T21:30:00Z'))).toBe('20260616')
    // 18:29Z is 23:59 IST on June 15; 18:30Z is already June 16 in India.
    expect(indiaDayKey(new Date('2026-06-15T18:29:59Z'))).toBe('20260615')
    expect(indiaDayKey(new Date('2026-06-15T18:30:00Z'))).toBe('20260616')
  })

  it('runs once inside the window when the day has not been reset yet', () => {
    const at = atIndiaMinutes('2026-06-15', RESET_MINUTE)
    expect(shouldRunNightlyReset(at, '20260614', 15)).toBe(true)
    expect(shouldRunNightlyReset(at, null, 15)).toBe(true)
  })

  it('does not run again for the same India day', () => {
    const at = atIndiaMinutes('2026-06-15', RESET_MINUTE + 5)
    expect(shouldRunNightlyReset(at, '20260615', 15)).toBe(false)
  })

  it('does not run before the window starts', () => {
    const at = atIndiaMinutes('2026-06-15', RESET_MINUTE - 1)
    expect(shouldRunNightlyReset(at, '20260614', 15)).toBe(false)
  })

  it('does not run after the window ends', () => {
    // Window of 15 minutes: 03:15 is 195, which is 180 + 15, outside the window.
    const at = atIndiaMinutes('2026-06-15', RESET_MINUTE + 15)
    expect(shouldRunNightlyReset(at, '20260614', 15)).toBe(false)
  })

  it('clamps the window between 10 and 120 minutes', () => {
    // A huge window is clamped to 120: 04:59 (299 min) is inside, 05:01 is outside.
    const inside = atIndiaMinutes('2026-06-15', RESET_MINUTE + 119)
    expect(shouldRunNightlyReset(inside, '20260614', 10_000)).toBe(true)
    const outside = atIndiaMinutes('2026-06-15', RESET_MINUTE + 121)
    expect(shouldRunNightlyReset(outside, '20260614', 10_000)).toBe(false)
    // A tiny window is clamped to 10: 03:09 is inside, 03:11 is outside.
    expect(shouldRunNightlyReset(atIndiaMinutes('2026-06-15', RESET_MINUTE + 9), '20260614', 0)).toBe(true)
    expect(shouldRunNightlyReset(atIndiaMinutes('2026-06-15', RESET_MINUTE + 11), '20260614', 0)).toBe(false)
  })
})