/**
 * The 3D city page body: three.js view with time playback, camera presets,
 * follow mode and pick panels. Without WebGL it falls back to the 2D map
 * with a short explanation. Controls float over the canvas as compact chips.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getLines, getStation, mapData, trainsAt, type Train } from '@twin/shared'
import { apiFetch, type ApiSettings, type ApiStation } from '../../lib/api'
import { useAuth } from '../../auth'
import { Button } from '../ui/Button'
import { LoadingState } from '../ui/States'
import { formatIndiaTime, indiaMinuteOfDay, instantAtIndiaMinute, isIndiaNight } from '../../lib/time'
import { minuteToLabel, trackFill } from '../../lib/format'
import { Maximize, Moon, Pause, Play, Sun, ZoomIn, ZoomOut } from 'lucide-react'
import { nightFactorAt } from '../../lib/daylight'
import { TwinMap } from '../map/TwinMap'
import { webglAvailable } from './webgl'
import type { CityApp, CityPick, CityView } from './app'
import { StationPanel, TrainPanel, type StationPanelData } from './panel'

type PlaybackMode = 'live' | 'playing' | 'paused'
type Speed = 1 | 10 | 60

/** The moment the site replays when it is India night and no ?at= was given. */
const REPLAY_MINUTE = 540 // 09:00

const chipClass = (active: boolean): string =>
  active
    ? 'inline-flex h-9 shrink-0 cursor-pointer select-none items-center rounded-full border border-accent bg-accent-soft px-3 text-xs font-medium text-ink'
    : 'inline-flex h-9 shrink-0 cursor-pointer select-none items-center rounded-full border border-border bg-surface/95 px-3 text-xs font-medium text-ink-soft hover:text-ink'

const iconBtnClass =
  'inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border bg-surface/95 text-ink-soft hover:text-ink'

interface City3DProps {
  /** An ISO instant from the `?at=` query parameter, or null for live mode. */
  atParam: string | null
}

export function City3D({ atParam }: City3DProps) {
  // At India night without a requested moment, replay the busy morning instead of
  // showing an empty, frozen city. Any deliberate time change ends the replay.
  const startReplay = atParam === null && isIndiaNight(new Date())
  const [webgl] = useState(() => webglAvailable())
  const [failed, setFailed] = useState(false)
  const [appReady, setAppReady] = useState(false)
  const [mode, setMode] = useState<PlaybackMode>(atParam !== null || startReplay ? 'playing' : 'live')
  const [speed, setSpeed] = useState<Speed>(atParam !== null || startReplay ? 10 : 1)
  const [sliderMinute, setSliderMinute] = useState(() => {
    if (atParam !== null) {
      const parsed = new Date(atParam)
      if (!Number.isNaN(parsed.getTime())) return indiaMinuteOfDay(parsed)
    }
    return startReplay ? REPLAY_MINUTE : indiaMinuteOfDay(new Date())
  })
  const [replayActive, setReplayActive] = useState(startReplay)
  const [trainCount, setTrainCount] = useState(0)
  const [serviceClosed, setServiceClosed] = useState(false)
  const [selection, setSelection] = useState<CityPick | null>(null)
  const [trainPanel, setTrainPanel] = useState<Train | null>(null)
  const [following, setFollowing] = useState(false)
  const [reducedMotion, setReducedMotion] = useState(false)
  const [hintDismissed, setHintDismissed] = useState(false)
  const [labelsVisible, setLabelsVisible] = useState(true)

  const wrapRef = useRef<HTMLDivElement | null>(null)
  const sliderRef = useRef<HTMLInputElement | null>(null)
  const appRef = useRef<CityApp | null>(null)
  const atRef = useRef<number>(startReplay ? instantAtIndiaMinute(new Date(), REPLAY_MINUTE).getTime() : Date.now())
  const modeRef = useRef<PlaybackMode>(mode)
  const speedRef = useRef<Speed>(speed)
  const trainsRef = useRef<Train[]>([])
  const lastSyncRef = useRef(-Number.MAX_VALUE)
  const lastKeyRef = useRef('')
  const lastPanelKeyRef = useRef('')
  const selectionRef = useRef<CityPick | null>(null)

  useEffect(() => {
    modeRef.current = mode
  }, [mode])
  useEffect(() => {
    speedRef.current = speed
  }, [speed])
  useEffect(() => {
    selectionRef.current = selection
  }, [selection])

  // The city teaser also appears on the public landing page: skip the
  // session-only endpoints for anonymous visitors so their console stays clean.
  const { user } = useAuth()
  const stationsQ = useQuery({
    queryKey: ['stations'],
    queryFn: () => apiFetch<{ stations: ApiStation[] }>('/api/stations'),
    refetchInterval: 15_000,
    enabled: user !== null,
  })
  const settingsQ = useQuery({
    queryKey: ['settings'],
    queryFn: () => apiFetch<{ settings: ApiSettings }>('/api/settings'),
    staleTime: 60_000,
    enabled: user !== null,
  })
  const ticketsPerTrain = settingsQ.data?.settings?.ticketsPerTrain ?? 150
  const stations = stationsQ.data?.stations ?? []

  const stationPanelData = (id: string): StationPanelData | null => {
    const base = getStation(id)
    if (base === undefined) return null
    const api = stations.find(s => s.id === id)
    return {
      id: base.id,
      name: api?.name ?? base.name,
      nameMr: api?.nameMr ?? base.nameMr,
      lines: api?.lines ?? base.lines,
      interchange: api?.interchange ?? base.interchange,
      passengers: api?.passengers ?? null,
      powerKw: api?.power_kw ?? null,
    }
  }

  /** Refresh train list and panel state; `force` refreshes even inside the 1 s throttle. */
  const sync = useCallback((force: boolean): void => {
    const at = new Date(atRef.current)
    const trains = trainsAt(at)
    trainsRef.current = trains
    if (force || performance.now() - lastSyncRef.current >= 1000) {
      lastSyncRef.current = performance.now()
      setServiceClosed(trains.length === 0)
      setSliderMinute(indiaMinuteOfDay(at))
      const key = trains.map(t => t.id).join('|')
      if (force || key !== lastKeyRef.current) {
        lastKeyRef.current = key
        setTrainCount(trains.length)
      }
      const sel = selectionRef.current
      const open = sel !== null && sel.kind === 'train' ? trains.find(t => t.id === sel.id) ?? null : null
      const panelKey =
        open === null
          ? ''
          : [open.id, open.direction, open.status, open.stationId ?? '', open.nextStationId ?? '', open.nextArrival ?? ''].join('|')
      if (force || panelKey !== lastPanelKeyRef.current) {
        lastPanelKeyRef.current = panelKey
        setTrainPanel(open)
      }
    }
  }, [])

  const handlePick = useCallback((pick: CityPick | null): void => {
    setSelection(pick)
    selectionRef.current = pick
    if (pick === null || pick.kind !== 'train') {
      setTrainPanel(null)
      return
    }
    const t = trainsRef.current.find(train => train.id === pick.id) ?? null
    setTrainPanel(t)
  }, [])

  // Follow mode: keep the camera locked on the selected train while it runs.
  useEffect(() => {
    appRef.current?.setFollow(following && trainPanel !== null ? trainPanel.id : null)
  }, [following, trainPanel, appReady])

  const toggleFollow = (): void => {
    if (following) {
      setFollowing(false)
      return
    }
    if (trainPanel === null && trainsRef.current.length > 0) {
      const first = trainsRef.current[0]
      const pick: CityPick = { kind: 'train', id: first.id }
      setSelection(pick)
      selectionRef.current = pick
      setTrainPanel(first)
    }
    setFollowing(true)
  }

  const flyTo = (view: CityView): void => {
    setFollowing(false)
    appRef.current?.flyTo(view)
  }

  const toggleLabels = (): void => {
    const next = !labelsVisible
    setLabelsVisible(next)
    appRef.current?.setLabelsVisible(next)
  }

  // `?at=` starts playback at that moment.
  useEffect(() => {
    if (atParam === null) return
    const parsed = new Date(atParam)
    if (Number.isNaN(parsed.getTime())) return
    atRef.current = parsed.getTime()
    setMode('playing')
    setSpeed(10)
    setReplayActive(false)
  }, [atParam])

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => setReducedMotion(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  // The clock: every frame (or every 5 s with reduced motion) it moves the
  // simulated time forward and refreshes the train list.
  useEffect(() => {
    if (reducedMotion) {
      sync(true)
      const id = window.setInterval(() => {
        if (modeRef.current === 'live') atRef.current = Date.now()
        else if (modeRef.current === 'playing') atRef.current += 5000 * speedRef.current
        sync(false)
      }, 5000)
      return () => window.clearInterval(id)
    }
    let raf = 0
    let last = performance.now()
    const step = (now: number): void => {
      const dt = Math.max(0, now - last)
      last = now
      if (modeRef.current === 'live') atRef.current = Date.now()
      else if (modeRef.current === 'playing') atRef.current += dt * speedRef.current
      sync(false)
      raf = requestAnimationFrame(step)
    }
    sync(true)
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [reducedMotion, sync])

  // Create the three.js app once, in its own chunk.
  useEffect(() => {
    if (!webgl || failed) return
    let cancelled = false
    void import('./app').then(({ createCityApp }) => {
      if (cancelled) return
      const el = wrapRef.current
      if (el === null) return
      try {
        const app = createCityApp(el, {
          getTime: () => atRef.current,
          isDark: () => document.documentElement.classList.contains('dark'),
          onPick: handlePick,
        })
        appRef.current = app
        setAppReady(true)
      } catch {
        setFailed(true)
      }
    }).catch(() => {
      if (!cancelled) setFailed(true)
    })
    return () => {
      cancelled = true
      appRef.current?.dispose()
      appRef.current = null
    }
  }, [webgl, failed, handlePick])

  const setTime = useCallback((minute: number): void => {
    atRef.current = instantAtIndiaMinute(new Date(), minute).getTime()
    setMode('paused')
    setSliderMinute(minute)
    setReplayActive(false)
    sync(true)
    appRef.current?.refresh()
  }, [sync])

  // React's onChange dedupes programmatic value changes through its value
  // tracker, so a plain DOM listener catches every slider change.
  useEffect(() => {
    const el = sliderRef.current
    if (el === null) return
    const onNative = () => setTime(Number(el.value))
    el.addEventListener('input', onNative)
    el.addEventListener('change', onNative)
    return () => {
      el.removeEventListener('input', onNative)
      el.removeEventListener('change', onNative)
    }
  }, [setTime])

  const goLive = (): void => {
    atRef.current = Date.now()
    setMode('live')
    setReplayActive(false)
    sync(true)
    appRef.current?.refresh()
  }

  const stationName = (id: string): string => getStation(id)?.name ?? id

  if (!webgl || failed) {
    return (
      <div className="relative h-full w-full overflow-hidden bg-bg">
        <p className="absolute left-1/2 top-14 z-20 -translate-x-1/2 rounded-xl border border-border bg-surface p-3 text-sm text-ink-soft">
          3D is not available on this device.
        </p>
        <div data-testid="city-3d" data-trains={trainCount} className="h-full w-full">
          <TwinMap atParam={atParam} />
        </div>
      </div>
    )
  }

  const selectedStation = selection !== null && selection.kind === 'station' ? stationPanelData(selection.id) : null
  /** True when the shown moment is India night: the jump button then offers day. */
  const night = nightFactorAt(sliderMinute / 60) > 0.5

  return (
    <div className="relative h-full w-full overflow-hidden bg-bg">
      <div
        ref={wrapRef}
        data-testid="city-3d"
        data-trains={trainCount}
        className="absolute inset-0"
        onPointerDownCapture={() => setHintDismissed(true)}
        onWheelCapture={() => setHintDismissed(true)}
      >
        {!appReady && (
          <div className="absolute inset-0 flex items-center justify-center">
            <LoadingState label="Loading 3D city" />
          </div>
        )}
      </div>

      {/* Floating controls: camera chips on the left, view buttons on the right. */}
      <div className="pointer-events-none absolute inset-x-2 top-2 z-10 flex flex-wrap items-start gap-1.5 md:flex-nowrap md:justify-between">
        <div role="region" aria-label="Camera views" tabIndex={0} className="chip-scroll pointer-events-auto flex w-full min-w-0 flex-nowrap gap-1.5 overflow-x-auto md:w-auto md:flex-1">
          <button type="button" aria-pressed={following} onClick={toggleFollow} className={chipClass(following)}>
            Follow a train
          </button>
          <button type="button" onClick={() => flyTo('sitabuldi')} className={chipClass(false)}>Sitabuldi</button>
          <button type="button" onClick={() => flyTo('airport')} className={chipClass(false)}>Airport</button>
          <button type="button" onClick={() => flyTo('city')} className={chipClass(false)}>Whole city</button>
          <button type="button" aria-pressed={labelsVisible} onClick={toggleLabels} className={chipClass(labelsVisible)}>Station names</button>
        </div>
        <div className="pointer-events-auto ml-auto flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            title={night ? 'Show 12:00, full day' : 'Show 21:30, night'}
            aria-label={night ? 'Show the city in full day' : 'Show the city at night'}
            onClick={() => setTime(night ? 720 : 1290)}
            className={iconBtnClass}
          >
            {night ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
          </button>
          <button type="button" aria-label="Zoom in" onClick={() => appRef.current?.zoomBy(1 / 1.3)} className={iconBtnClass}>
            <ZoomIn size={16} aria-hidden="true" />
          </button>
          <button type="button" aria-label="Zoom out" onClick={() => appRef.current?.zoomBy(1.3)} className={iconBtnClass}>
            <ZoomOut size={16} aria-hidden="true" />
          </button>
          <button type="button" aria-label="Reset view" onClick={() => appRef.current?.resetView()} className={iconBtnClass}>
            <Maximize size={16} aria-hidden="true" />
          </button>
        </div>
      </div>

      <a
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noreferrer"
        className="absolute bottom-2 left-2 z-10 inline-flex min-h-10 items-center rounded-md border border-border bg-surface px-3 text-xs text-ink-soft hover:text-ink"
      >
        {mapData.credit}
      </a>

      {/* Line legend: which colour is which metro line, like the 2D map's legend. */}
      <div className="pointer-events-none absolute right-2 top-1/2 z-10 flex -translate-y-1/2 flex-col items-end gap-1">
        {getLines().map((l) => (
          <span
            key={l.id}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface/90 px-2 py-1 text-[10px] font-medium text-ink-soft shadow-sm"
          >
            <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: l.color }} />
            {l.name}
          </span>
        ))}
      </div>

      {/* Bottom centre: replay and service notices above the time controls. */}
      <div className="pointer-events-none absolute inset-x-2 bottom-12 z-10 flex flex-col items-center gap-1.5 md:bottom-3">
        {replayActive && (
          <div data-testid="replay-chip" className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-border bg-surface/95 px-3 py-1.5 text-xs shadow-sm">
            <span className="font-medium text-ink">Replay of 09:00</span>
            <Button size="sm" variant="primary" onClick={goLive}>Live</Button>
          </div>
        )}
        {serviceClosed && (
          <div className="pointer-events-auto inline-flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-xl border border-border bg-surface/95 px-2.5 py-1 text-xs shadow-sm">
            <span className="text-ink">The service is closed. Trains run from 06:00 to 22:00.</span>
            <Button size="sm" onClick={() => setTime(540)}>Show 09:00</Button>
          </div>
        )}
        {!hintDismissed && (
          <p className="pointer-events-none rounded-full bg-surface/85 px-3 py-1 text-xs text-ink-soft shadow-sm">
            <span className="hidden md:inline">Drag to turn, scroll to zoom. The district blocks are made-up shapes, not real buildings.</span>
            <span className="md:hidden">Drag to turn, pinch to zoom. Blocks are made-up shapes.</span>
          </p>
        )}
        <div className="pointer-events-auto flex w-full flex-nowrap items-center justify-center gap-1 rounded-xl border border-border bg-surface/95 px-2 py-1.5 shadow-sm md:gap-2 md:px-3 md:py-2 lg:max-w-2xl">
          <label htmlFor="city-time-slider" className="text-[10px] font-medium text-ink-soft sm:text-xs">Time</label>
          <span className="tnum w-10 text-center text-xs font-semibold text-ink sm:w-12" aria-hidden="true">{minuteToLabel(sliderMinute)}</span>
          <input
            ref={sliderRef}
            id="city-time-slider"
            type="range"
            min={0}
            max={1439}
            step={1}
            value={sliderMinute}
            onChange={(e) => setTime(Number(e.target.value))}
            style={{ background: trackFill(sliderMinute / 1439) }}
            className="day-slider min-w-16 flex-1 cursor-pointer sm:w-56 sm:flex-none"
          />
          <Button variant={mode === 'playing' ? 'secondary' : 'primary'} size="sm" onClick={() => setMode('playing')}>
            <Play size={12} aria-hidden="true" /> <span className="hidden sm:inline">Play</span><span className="sr-only sm:hidden">Play</span>
          </Button>
          <Button variant={mode === 'playing' ? 'primary' : 'secondary'} size="sm" onClick={() => setMode('paused')}>
            <Pause size={12} aria-hidden="true" /> <span className="hidden sm:inline">Pause</span><span className="sr-only sm:hidden">Pause</span>
          </Button>
          <label className="flex items-center gap-1 text-[10px] text-ink-soft sm:text-xs">
            <span className="hidden sm:inline">Speed</span>
            <select
              aria-label="Speed"
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value) as Speed)}
              className="h-8 w-14 cursor-pointer rounded-lg border border-border-strong bg-surface px-1 text-xs text-ink sm:w-auto"
            >
              <option value={1}>1x</option>
              <option value={10}>10x</option>
                <option value={60}>60x</option>
            </select>
          </label>
          <Button variant={mode === 'live' ? 'primary' : 'secondary'} size="sm" onClick={goLive}>Live</Button>
        </div>
      </div>

      {selectedStation !== null && (
        <StationPanel station={selectedStation} onClose={() => { setSelection(null); setTrainPanel(null) }} />
      )}
      {trainPanel !== null && (
        <TrainPanel
          train={trainPanel}
          stationName={stationName}
          at={new Date(atRef.current)}
          ticketsPerTrain={ticketsPerTrain}
          onClose={() => { setSelection(null); setTrainPanel(null) }}
        />
      )}
    </div>
  )
}