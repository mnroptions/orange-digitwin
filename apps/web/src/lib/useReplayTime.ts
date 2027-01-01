import { useCallback, useMemo, useRef, useState } from 'react'
import { minutesSinceIndiaMidnight, SERVICE_END_MIN, SERVICE_START_MIN } from '@twin/shared'
import { formatIndiaTime, instantAtIndiaMinute } from './time'

/**
 * The shared "when is now" for pages that show live data.
 *
 * - `auto` (default): real time while the service runs (06:00–22:00 IST);
 *   when the service is closed the page shows a replay of 09:00 — the busiest
 *   hour — so the screens never look dead at night.
 * - `?at=<ISO>` pins a fixed instant (used by the map and the checker).
 * - `goLive()` switches to real time even while the service is closed;
 *   `goReplay()` returns to the automatic behaviour.
 */

/** 09:00 India time — the replay baseline when the service is closed. */
export const REPLAY_MINUTE = 9 * 60

export type ClockMode = 'auto' | 'live' | 'fixed'

/** True when the simulated service is closed at `at` (outside 06:00–22:00 IST). */
export function serviceClosed(at: Date): boolean {
  const m = minutesSinceIndiaMidnight(at)
  return m < SERVICE_START_MIN || m > SERVICE_END_MIN
}

export interface ReplayClock {
  /** Which mode the clock is in. */
  mode: ClockMode
  /** True when the real (non-replay) time is outside the service hours. */
  closedNow: boolean
  /** True when the page is actually showing replayed content — a pinned `?at=`
   *  time, or the automatic 09:00 replay while the service is closed. This is
   *  what the "Go live" control should key off: during real live time there is
   *  nothing to go back to. */
  replaying: boolean
  /** The current virtual time. */
  now(): Date
  /** Badge text such as "Replay of 09:00"; null when simply live. */
  label(): string | null
  /** Switch to real time (shows an empty night city while closed). */
  goLive(): void
  /** Switch back to the automatic replay of 09:00. */
  goReplay(): void
}

function fixedParam(): Date | null {
  if (typeof window === 'undefined') return null
  const param = new URLSearchParams(window.location.search).get('at')
  if (!param) return null
  const parsed = new Date(param)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

export function useReplayTime(): ReplayClock {
  const [mode, setMode] = useState<ClockMode>(() => (fixedParam() ? 'fixed' : 'auto'))
  // The instant the replay counts from, and when counting started.
  const baseRef = useRef<Date | null>(null)
  const startedRef = useRef<number | null>(null)

  const replayBase = useMemo(
    () => (mode === 'fixed' ? fixedParam() ?? new Date() : instantAtIndiaMinute(new Date(), REPLAY_MINUTE)),
    [mode],
  )

  const ensureBase = useCallback((): Date => {
    if (baseRef.current == null) {
      baseRef.current = replayBase
      startedRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now()
    }
    return baseRef.current
  }, [replayBase])

  const now = useCallback((): Date => {
    if (mode === 'live') return new Date()
    if (mode === 'fixed') {
      const base = ensureBase()
      const started = startedRef.current ?? (startedRef.current = Date.now())
      return new Date(base.getTime() + (Date.now() - started))
    }
    // auto: real time, but a replay of 09:00 while the service is closed.
    const real = new Date()
    if (!serviceClosed(real)) return real
    const base = ensureBase()
    const started = startedRef.current ?? Date.now()
    return new Date(base.getTime() + (Date.now() - started))
  }, [mode, ensureBase])

  const closedNow = serviceClosed(new Date())

  const label = useCallback((): string | null => {
    if (mode === 'fixed') return `Replay of ${formatIndiaTime(ensureBase())}`
    if (mode === 'auto' && closedNow) return `Replay of ${formatIndiaTime(instantAtIndiaMinute(new Date(), REPLAY_MINUTE))}`
    return null
  }, [mode, closedNow, ensureBase])

  const goLive = useCallback(() => setMode('live'), [])
  const goReplay = useCallback(() => setMode('auto'), [])

  // True when the page actually shows replayed content: a pinned ?at= time,
  // or the automatic 09:00 replay while the service is closed.
  const replaying = mode === 'fixed' || (mode === 'auto' && closedNow)

  return { mode, closedNow, replaying, now, label, goReplay, goLive }
}