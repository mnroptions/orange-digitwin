import { minutesSinceIndiaMidnight } from '@twin/shared'

/** 03:00 India time: the minute of the India day when the demo data is reset. */
export const RESET_MINUTE = 180

/** The reset window never spans more than this many minutes, so it cannot wrap past midnight. */
export const RESET_WINDOW_MAX_MINUTES = 120

/** The India day of `at` as `YYYYMMDD`, for "already reset today" checks. Pure. */
export function indiaDayKey(at: Date): string {
  const ist = new Date(at.getTime() + 330 * 60_000)
  return ist.toISOString().slice(0, 10).replace(/-/g, '')
}

/**
 * Whether the nightly reset should run now: inside the window that starts at
 * 03:00 India time, and not yet run for this India day. Pure.
 */
export function shouldRunNightlyReset(at: Date, lastResetDay: string | null, windowMinutes: number): boolean {
  const minutes = minutesSinceIndiaMidnight(at)
  const window = Math.min(RESET_WINDOW_MAX_MINUTES, Math.max(10, windowMinutes))
  return minutes >= RESET_MINUTE && minutes < RESET_MINUTE + window && indiaDayKey(at) !== lastResetDay
}