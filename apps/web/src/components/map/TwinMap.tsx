import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { getLine, getLines, mapData, positionAt, trainLoadFraction, trainsAt, type LineId, type Train } from '@twin/shared'
import { apiFetch, describeError, type ApiSettings, type ApiStation } from '../../lib/api'
import { Button } from '../ui/Button'
import { LineBadges } from '../ui/LineBadge'
import { SimBadge } from '../ui/Badge'
import { ErrorState, LoadingState } from '../ui/States'
import { ArrowRight, Crosshair, List, Maximize, Pause, Play, X, ZoomIn, ZoomOut } from 'lucide-react'
import { formatIndiaTime, indiaMinuteOfDay, instantAtIndiaMinute, isIndiaNight } from '../../lib/time'
import { fmtNumber, minuteToLabel } from '../../lib/format'
import { MapLegend } from './MapLegend'
import { labelFont, placeStationLabels, stationRadius } from './labels'

type PlaybackMode = 'live' | 'playing' | 'paused'
type Speed = 1 | 10 | 60

interface ViewState {
  x: number
  y: number
  k: number
}

interface MapLayers {
  roads: boolean
  water: boolean
  stations: boolean
  trains: boolean
  sensors: boolean
  names: boolean
}

const MIN_ZOOM = 0.5
const MAX_ZOOM = 12
const DRAG_THRESHOLD_PX = 3
/** Centre of the viewBox in map units; the follow mode keeps the train here. */
const VIEW_CENTER = {
  x: mapData.viewBox[0] + mapData.viewBox[2] / 2,
  y: mapData.viewBox[1] + mapData.viewBox[3] / 2,
}
/** The moment the site replays when it is India night and no ?at= was given. */
const REPLAY_MINUTE = 540 // 09:00

const LAYER_DEFS: { key: keyof MapLayers; label: string }[] = [
  { key: 'roads', label: 'Roads' },
  { key: 'water', label: 'Water' },
  { key: 'stations', label: 'Stations' },
  { key: 'trains', label: 'Trains' },
  { key: 'sensors', label: 'Sensors' },
  { key: 'names', label: 'Station names' },
]

const chipClass = (active: boolean): string =>
  active
    ? 'inline-flex h-9 shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-full border border-accent bg-accent-soft px-3 text-xs font-medium text-ink'
    : 'inline-flex h-9 shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-full border border-border bg-surface/95 px-3 text-xs font-medium text-ink-soft hover:text-ink'

/** The chip's dot is the real checkbox: visible, focusable, keyboard-operable. */
const chipInputClass =
  'h-3 w-3 shrink-0 cursor-pointer appearance-none rounded-full border border-ink-faint bg-surface transition-colors checked:border-accent checked:bg-accent'

const iconBtnClass =
  'inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border bg-surface/95 text-ink-soft hover:text-ink'

function clampZoom(k: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k))
}

/** Heading (degrees) of a train, from its neighbours on the track. */
function trainAngle(train: Train): number {
  const eps = 0.02
  const back = positionAt(train.line, train.km - eps)
  const ahead = positionAt(train.line, train.km + eps)
  const from = train.direction === 'up' ? back : ahead
  const to = train.direction === 'up' ? ahead : back
  const dx = to.x - from.x
  const dy = to.y - from.y
  if (dx === 0 && dy === 0) return 0
  return (Math.atan2(dy, dx) * 180) / Math.PI
}

function trainTransform(train: Train): string {
  return `translate(${train.x} ${train.y}) rotate(${trainAngle(train)})`
}

/** Identity of the train as shown in the detail panel: any field change refreshes the panel. */
function panelKey(train: Train | null): string {
  if (train === null) return ''
  return [train.id, train.direction, train.status, train.stationId ?? '', train.nextStationId ?? '', train.nextArrival ?? ''].join('|')
}

/** "up (towards Lakhadi)" — the raw direction plus the terminus it heads to. */
function directionLabel(train: Train): string {
  const line = getLine(train.line)
  if (line === undefined || line.stations.length === 0) return train.direction
  const terminus = train.direction === 'up' ? line.stations[line.stations.length - 1] : line.stations[0]
  return `${train.direction} (towards ${terminus.name})`
}

/** The route a train still has to travel, from its current km to its terminus. */
function routeAhead(train: Train): string {
  const line = getLine(train.line)
  if (line === undefined) return ''
  const ahead = train.direction === 'up'
    ? line.points.filter((p) => p[2] >= train.km - 0.01)
    : line.points.filter((p) => p[2] <= train.km + 0.01)
  const ordered = train.direction === 'up' ? ahead : [...ahead].reverse()
  if (ordered.length < 2) return ''
  return ordered.map((p) => `${p[0]},${p[1]}`).join(' ')
}

interface TwinMapProps {
  /** An ISO instant from the `?at=` query parameter, or null for live mode. */
  atParam: string | null
}

/**
 * The live city map: pan, zoom, layers, time travel and train animation.
 * Train positions are updated imperatively through refs so the 60fps loop
 * never re-renders React. The map fills its container edge to edge; all
 * controls float over it as compact chips.
 */
export function TwinMap({ atParam }: TwinMapProps) {
  // At India night without a requested moment, replay the busy morning instead of
  // showing an empty, frozen map. Any deliberate time change ends the replay.
  const startReplay = atParam === null && isIndiaNight(new Date())
  const [layers, setLayers] = useState<MapLayers>({ roads: true, water: true, stations: true, trains: true, sensors: true, names: true })
  const [view, setView] = useState<ViewState>({ x: 0, y: 0, k: 1 })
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
  const [trainIds, setTrainIds] = useState<{ id: string; line: LineId }[]>([])
  const [serviceClosed, setServiceClosed] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [trainPanel, setTrainPanel] = useState<Train | null>(null)
  const [arrivedStations, setArrivedStations] = useState<string[]>([])
  const [reducedMotion, setReducedMotion] = useState(false)
  const [hintDismissed, setHintDismissed] = useState(false)
  const [rosterOpen, setRosterOpen] = useState(false)
  const [followId, setFollowId] = useState<string | null>(null)
  const [roster, setRoster] = useState<Train[]>([])

  const svgRef = useRef<SVGSVGElement | null>(null)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const sliderRef = useRef<HTMLInputElement | null>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  const atRef = useRef<number>(startReplay ? instantAtIndiaMinute(new Date(), REPLAY_MINUTE).getTime() : Date.now())
  const modeRef = useRef<PlaybackMode>(mode)
  const speedRef = useRef<Speed>(speed)
  const trainEls = useRef(new Map<string, SVGGElement>())
  const trainRefCbs = useRef(new Map<string, (el: SVGGElement | null) => void>())
  const lastTrains = useRef<Train[]>([])
  const lastLabelUpdate = useRef(-Number.MAX_VALUE)
  const lastTrainKey = useRef('')
  const trainPanelRef = useRef<Train | null>(null)
  const lastPanelKey = useRef('')
  const lastArrivedKey = useRef('')
  const movedRef = useRef(false)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const pinchRef = useRef<number | null>(null)
  const draggingRef = useRef(false)
  const viewRef = useRef<ViewState>(view)
  const rosterOpenRef = useRef(rosterOpen)
  const followIdRef = useRef<string | null>(followId)
  const followGRef = useRef<SVGGElement | null>(null)
  const followOffset = useRef({ x: 0, y: 0 })
  const lastRosterKey = useRef('')

  useEffect(() => {
    modeRef.current = mode
  }, [mode])
  useEffect(() => {
    speedRef.current = speed
  }, [speed])
  useEffect(() => {
    viewRef.current = view
  }, [view])
  useEffect(() => {
    rosterOpenRef.current = rosterOpen
  }, [rosterOpen])
  useEffect(() => {
    followIdRef.current = followId
  }, [followId])

  const stationsQ = useQuery({
    queryKey: ['stations'],
    queryFn: () => apiFetch<{ stations: ApiStation[] }>('/api/stations'),
    refetchInterval: 15_000,
  })
  const settingsQ = useQuery({
    queryKey: ['settings'],
    queryFn: () => apiFetch<{ settings: ApiSettings }>('/api/settings'),
    staleTime: 60_000,
  })
  const ticketsPerTrain = settingsQ.data?.settings?.ticketsPerTrain ?? 150
  const stations = stationsQ.data?.stations ?? []
  const selected = stations.find((s) => s.id === selectedId) ?? null
  const maxPassengers = Math.max(1, ...stations.map((s) => s.passengers ?? 0))

  const [vbX, vbY, vbW, vbH] = mapData.viewBox

  // The screen scale of the viewBox with `slice`, so labels keep a constant on-screen
  // size and the map covers its container without letterboxing.
  useLayoutEffect(() => {
    const el = wrapRef.current
    if (el === null) return
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight })
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
  const svgScale = box.w > 0 && box.h > 0 ? Math.max(box.w / vbW, box.h / vbH) : 1
  const nameFont = labelFont(svgScale, view.k)
  // Scale bar: a round distance that measures 30–130 px on screen at the current zoom.
  const scaleBar = useMemo(() => {
    const pxPerKm = Math.max(0.0001, svgScale * view.k * mapData.unitsPerKm)
    const rawKm = 72 / pxPerKm
    const pow = Math.pow(10, Math.floor(Math.log10(rawKm)))
    const mantissa = rawKm / pow
    let km = (mantissa >= 5 ? 5 : mantissa >= 2 ? 2 : 1) * pow
    while (km * pxPerKm < 30) km *= 2
    while (km * pxPerKm > 130) km /= 2
    return { km, px: km * pxPerKm }
  }, [svgScale, view.k])
  // Radius of an invisible tap target that measures 40 px on screen at any zoom.
  // 22 (not 20) so the transparent hit circle measures a little over 40px
  // on screen, clearing the phone touch-target minimum.
  const hitRadius = 22 / Math.max(0.0001, svgScale * view.k)
  const labels = useMemo(
    () => placeStationLabels(stations, maxPassengers, nameFont, { x: vbX, y: vbY, width: vbW, height: vbH }),
    [stations, maxPassengers, nameFont, vbX, vbY, vbW, vbH],
  )
  const labelName = useMemo(() => new Map(stations.map((s) => [s.id, s.name])), [stations])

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

  /**
   * Stop following a train: the wrapper offset is folded into the view state so the
   * picture on screen does not jump, and the wrapper returns to the identity.
   */
  const cancelFollow = useCallback((): void => {
    if (followIdRef.current === null) return
    followIdRef.current = null
    setFollowId(null)
    const o = followOffset.current
    if (o.x !== 0 || o.y !== 0) {
      setView((v) => ({ ...v, x: v.x + o.x, y: v.y + o.y }))
    }
    o.x = 0
    o.y = 0
    followGRef.current?.setAttribute('transform', 'translate(0 0)')
  }, [])

  const syncTrains = useCallback((nowMs: number, force = false) => {
    const at = new Date(atRef.current)
    const trains = trainsAt(at)
    lastTrains.current = trains
    for (const t of trains) {
      const el = trainEls.current.get(t.id)
      if (el !== undefined) el.setAttribute('transform', trainTransform(t))
    }
    // Follow mode: glide the wrapper group so the followed train stays at the centre
    // of the screen. Written through the ref, never through React state, so the
    // 60fps loop re-renders nothing.
    const fid = followIdRef.current
    if (fid !== null && followGRef.current !== null) {
      const t = trains.find((tr) => tr.id === fid)
      if (t === undefined) {
        cancelFollow()
      } else {
        const v = viewRef.current
        const targetX = VIEW_CENTER.x - v.x - v.k * t.x
        const targetY = VIEW_CENTER.y - v.y - v.k * t.y
        const o = followOffset.current
        o.x += (targetX - o.x) * 0.22
        o.y += (targetY - o.y) * 0.22
        followGRef.current.setAttribute('transform', `translate(${o.x} ${o.y})`)
      }
    }
    // Updating React state once per second keeps the slider and train list in step
    // without re-rendering at animation speed. `force` bypasses the throttle so a
    // deliberate time change (slider, preset button) refreshes the train list at once
    // instead of leaving stale trains on screen for up to a second.
    if (force || nowMs - lastLabelUpdate.current >= 1000) {
      lastLabelUpdate.current = nowMs
      setServiceClosed(trains.length === 0)
      const minute = indiaMinuteOfDay(at)
      setSliderMinute(minute)
      const key = trains.map((t) => `${t.id}:${t.line}`).join('|')
      if (key !== lastTrainKey.current) {
        lastTrainKey.current = key
        setTrainIds(trains.map((t) => ({ id: t.id, line: t.line })))
      }
      // The roster panel only re-renders while it is open, and only when what it
      // shows (direction, status, next station) actually changed.
      const rosterKey = trains.map((t) => `${t.id}:${t.direction}:${t.status}:${t.nextStationId ?? ''}`).join('|')
      if (rosterOpenRef.current && rosterKey !== lastRosterKey.current) {
        lastRosterKey.current = rosterKey
        setRoster(trains)
      }
      // Stations where a train is stopped right now get a pulse ring.
      const arrived: string[] = []
      for (const t of trains) {
        if (t.status === 'stopped' && t.stationId !== null && !arrived.includes(t.stationId)) arrived.push(t.stationId)
      }
      const arrivedKey = arrived.join('|')
      if (arrivedKey !== lastArrivedKey.current) {
        lastArrivedKey.current = arrivedKey
        setArrivedStations(arrived)
      }
      // Keep an open train panel in step with the timetable. The simulated minute is
      // part of the key so the load estimate refreshes as time advances.
      const openTrain = trainPanelRef.current
      if (openTrain !== null) {
        const current = trains.find((t) => t.id === openTrain.id) ?? null
        const currentKey = panelKey(current) + '|' + minute
        if (currentKey !== lastPanelKey.current) {
          lastPanelKey.current = currentKey
          trainPanelRef.current = current
          setTrainPanel(current)
        }
      }
    }
  }, [cancelFollow])

  useEffect(() => {
    let rafId = 0
    let intervalId: number | undefined
    let last = performance.now()
    const step = (now: number) => {
      // A frame timestamp can arrive earlier than the previous sample — most often the
      // first frame after a heavy initial paint, whose timestamp predates the moment the
      // effect ran. Without clamping, a negative dt rewinds the playback clock and the
      // first paint shows the minute before the requested ?at= moment.
      const dt = Math.max(0, now - last)
      last = now
      if (modeRef.current === 'live') atRef.current = Date.now()
      else if (modeRef.current === 'playing') atRef.current += dt * speedRef.current
      syncTrains(now)
      rafId = requestAnimationFrame(step)
    }
    const hasRaf = typeof window.requestAnimationFrame === 'function' && typeof window.cancelAnimationFrame === 'function'
    if (reducedMotion || !hasRaf) {
      // Reduced motion (or no animation frames): trains jump every 5 seconds.
      syncTrains(performance.now())
      intervalId = window.setInterval(() => {
        if (modeRef.current === 'playing') atRef.current += 5000 * speedRef.current
        else if (modeRef.current === 'live') atRef.current = Date.now()
        syncTrains(performance.now())
      }, 5000)
    } else {
      rafId = requestAnimationFrame(step)
    }
    return () => {
      if (rafId !== 0) cancelAnimationFrame(rafId)
      if (intervalId !== undefined) clearInterval(intervalId)
    }
  }, [reducedMotion, syncTrains])

  /** Follow one train with the camera, or stop following with null. */
  const toggleFollow = (id: string | null): void => {
    if (id === null || followIdRef.current === id) {
      cancelFollow()
      return
    }
    followIdRef.current = id
    setFollowId(id)
  }

  /** Center the view on a map point at a zoom of at least `minK`. */
  const centerOn = (x: number, y: number, minK: number): void => {
    const k2 = clampZoom(Math.max(viewRef.current.k, minK))
    const next = { x: VIEW_CENTER.x - k2 * x, y: VIEW_CENTER.y - k2 * y, k: k2 }
    viewRef.current = next
    setView(next)
  }

  /** Roster row: open the train panel, glide to the train and start following it. */
  const pickRosterTrain = (train: Train): void => {
    showTrainPanel(train)
    if (followIdRef.current !== null) {
      followIdRef.current = train.id
      setFollowId(train.id)
      return
    }
    centerOn(train.x, train.y, 2.2)
    followIdRef.current = train.id
    setFollowId(train.id)
  }

  const screenToViewBox = useCallback((clientX: number, clientY: number): { x: number; y: number } => {
    const svg = svgRef.current
    if (svg === null) return { x: 0, y: 0 }
    const ctm = svg.getScreenCTM?.() ?? null
    if (ctm === null) return { x: 0, y: 0 }
    const point = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse())
    return { x: point.x, y: point.y }
  }, [])

  const zoomAround = useCallback((center: { x: number; y: number }, factor: number) => {
    setView((v) => {
      const k2 = clampZoom(v.k * factor)
      const ratio = k2 / v.k
      return { x: center.x - (center.x - v.x) * ratio, y: center.y - (center.y - v.y) * ratio, k: k2 }
    })
  }, [])

  // Wheel zoom. The listener sits on the always-rendered wrapper, not on the svg:
  // while the stations load the svg is not in the DOM yet, and an effect keyed on the
  // mount of the page would never see it appear later.
  useEffect(() => {
    const el = wrapRef.current
    if (el === null) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      setHintDismissed(true)
      zoomAround(screenToViewBox(e.clientX, e.clientY), e.deltaY < 0 ? 1.12 : 1 / 1.12)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [screenToViewBox, zoomAround])

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    setHintDismissed(true)
    movedRef.current = false
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      pinchRef.current = Math.hypot(a.x - b.x, a.y - b.y)
    }
    if (draggingRef.current) return
    draggingRef.current = true
    const onMove = (ev: PointerEvent) => {
      const prev = pointers.current.get(ev.pointerId)
      if (prev === undefined) return
      const cur = { x: ev.clientX, y: ev.clientY }
      // The first real drag takes the view back from follow mode; the folded
      // offset keeps the picture exactly where it was.
      if (Math.abs(cur.x - prev.x) + Math.abs(cur.y - prev.y) > DRAG_THRESHOLD_PX && !movedRef.current) {
        movedRef.current = true
        cancelFollow()
      }
      pointers.current.set(ev.pointerId, cur)
      if (pointers.current.size === 1) {
        const from = screenToViewBox(prev.x, prev.y)
        const to = screenToViewBox(cur.x, cur.y)
        setView((v) => ({ ...v, x: v.x + (to.x - from.x), y: v.y + (to.y - from.y) }))
      } else if (pointers.current.size === 2 && pinchRef.current !== null && pinchRef.current > 0) {
        const [a, b] = [...pointers.current.values()]
        const dist = Math.hypot(a.x - b.x, a.y - b.y)
        if (dist > 0) {
          zoomAround(screenToViewBox((a.x + b.x) / 2, (a.y + b.y) / 2), dist / pinchRef.current)
          pinchRef.current = dist
        }
      }
    }
    const onUp = (ev: PointerEvent) => {
      pointers.current.delete(ev.pointerId)
      if (pointers.current.size < 2) pinchRef.current = null
      if (pointers.current.size === 0) {
        draggingRef.current = false
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  const setTime = useCallback((minute: number) => {
    atRef.current = instantAtIndiaMinute(new Date(), minute).getTime()
    setMode('paused')
    setSliderMinute(minute)
    setReplayActive(false)
    // Refresh the train list right away; the next throttled frame is up to a second away.
    syncTrains(performance.now(), true)
  }, [syncTrains])

  // React's onChange dedupes programmatic value changes through its value tracker, so a
  // slider moved by script would never reach setTime. A plain DOM listener catches every
  // change, however it was made (drag, keyboard, or direct value assignment).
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

  const goLive = () => {
    atRef.current = Date.now()
    setMode('live')
    setReplayActive(false)
  }

  const getTrainRef = (id: string) => {
    let cb = trainRefCbs.current.get(id)
    if (cb === undefined) {
      cb = (el: SVGGElement | null) => {
        if (el === null) {
          trainEls.current.delete(id)
          return
        }
        trainEls.current.set(id, el)
        const train = lastTrains.current.find((t) => t.id === id)
        if (train !== undefined) el.setAttribute('transform', trainTransform(train))
      }
      trainRefCbs.current.set(id, cb)
    }
    return cb
  }

  const timeLabel = minuteToLabel(sliderMinute)

  const showTrainPanel = (train: Train | null) => {
    trainPanelRef.current = train
    lastPanelKey.current = panelKey(train) + '|' + String(indiaMinuteOfDay(new Date(atRef.current)))
    setTrainPanel(train)
  }

  const selectStation = (id: string) => {
    if (movedRef.current) return
    showTrainPanel(null)
    setSelectedId((current) => (current === id ? null : id))
  }

  const selectTrain = (id: string) => {
    if (movedRef.current) return
    if (trainPanelRef.current?.id === id) {
      showTrainPanel(null)
      return
    }
    setSelectedId(null)
    showTrainPanel(lastTrains.current.find((t) => t.id === id) ?? null)
  }

  // Keyboard panning and zooming: arrows move the view, + and - zoom, Home resets.
  const onMapKeyDown = (e: React.KeyboardEvent<SVGSVGElement>) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Home' || e.key === '0') cancelFollow()
    const step = 48 / (svgScale * view.k)
    if (e.key === 'ArrowLeft') setView((v) => ({ ...v, x: v.x + step }))
    else if (e.key === 'ArrowRight') setView((v) => ({ ...v, x: v.x - step }))
    else if (e.key === 'ArrowUp') setView((v) => ({ ...v, y: v.y + step }))
    else if (e.key === 'ArrowDown') setView((v) => ({ ...v, y: v.y - step }))
    else if (e.key === '+' || e.key === '=') zoomAround(VIEW_CENTER, 1.25)
    else if (e.key === '-' || e.key === '_') zoomAround(VIEW_CENTER, 1 / 1.25)
    else if (e.key === 'Home' || e.key === '0') setView({ x: 0, y: 0, k: 1 })
    else return
    e.preventDefault()
  }

  const panelLoad = trainPanel === null ? null : Math.round(trainLoadFraction(trainPanel.id, new Date(atRef.current)) * ticketsPerTrain)
  const panelRoute = trainPanel === null ? '' : routeAhead(trainPanel)

  return (
    <div className="relative h-full w-full overflow-hidden bg-bg">
      <div ref={wrapRef} className="absolute inset-0">
        {stationsQ.isError ? (
          <div className="flex h-full items-center justify-center p-4">
            <ErrorState message={describeError(stationsQ.error)} onRetry={() => void stationsQ.refetch()} />
          </div>
        ) : stationsQ.isLoading ? (
          <div className="flex h-full items-center justify-center p-4">
            <LoadingState rows={4} />
          </div>
        ) : (
          <svg
            ref={svgRef}
            data-testid="twin-map"
            viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
            preserveAspectRatio="xMidYMid slice"
            className="h-full w-full touch-none focus-visible:outline-2 focus-visible:outline-accent"
            role="group"
            aria-label="Nagpur map with metro lines, stations, trains and sensors"
            aria-describedby="map-key-hint"
            tabIndex={0}
            onKeyDown={onMapKeyDown}
            onPointerDown={onPointerDown}
          >
            <g ref={followGRef}>
            <g data-testid="map-world" transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
              <path d={mapData.city} fill="var(--c-area)" stroke="var(--c-ink-faint)" strokeOpacity={0.75} strokeWidth={3} strokeDasharray="12 7" />
              {layers.roads && (
                <g>
                  {mapData.roads.map((road, i) => (
                    <path
                      key={i}
                      d={road.d}
                      fill="none"
                      stroke="var(--c-ink-faint)"
                      strokeOpacity={0.5}
                      strokeWidth={road.class === 'major' ? 2.8 : road.class === 'primary' ? 1.8 : 1.1}
                      strokeLinecap="round"
                    />
                  ))}
                </g>
              )}
              {layers.water && (
                <g>
                  {mapData.water.map((w, i) =>
                    w.kind === 'lake' ? (
                      <path key={i} d={w.d} fill="var(--c-water)" />
                    ) : (
                      <path key={i} d={w.d} fill="none" stroke="var(--c-water)" strokeWidth={3.2} strokeLinecap="round" />
                    ),
                  )}
                </g>
              )}
              {getLines().map((line) => (
                <g key={line.id}>
                  <polyline
                    points={line.points.map((p) => `${p[0]},${p[1]}`).join(' ')}
                    fill="none"
                    stroke="var(--c-bg)"
                    strokeWidth={8}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <polyline
                    points={line.points.map((p) => `${p[0]},${p[1]}`).join(' ')}
                    fill="none"
                    stroke={line.color}
                    strokeWidth={5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>
              ))}
              {panelRoute !== '' && trainPanel !== null && (
                <polyline
                  data-testid="train-route"
                  points={panelRoute}
                  fill="none"
                  stroke={getLine(trainPanel.line)?.color ?? 'var(--c-accent)'}
                  strokeWidth={9}
                  strokeOpacity={0.35}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  pointerEvents="none"
                />
              )}
              {layers.sensors && (
                <g>
                  {mapData.sites.map((site) => (
                    <rect
                      key={site.id}
                      x={site.x - 4}
                      y={site.y - 4}
                      width={8}
                      height={8}
                      fill="var(--c-warning)"
                      transform={`rotate(45 ${site.x} ${site.y})`}
                    />
                  ))}
                </g>
              )}
              {layers.trains && (
                <g>
                  {trainIds.map((t) => {
                    const live = lastTrains.current.find((tr) => tr.id === t.id)
                    return (
                    <g
                      key={t.id}
                      className="train cursor-pointer"
                      data-testid="train"
                      data-train-id={t.id}
                      data-line={t.line}
                      tabIndex={0}
                      role="button"
                      aria-label={`${getLine(t.line)?.name ?? t.line} train${live === undefined ? '' : `, ${live.direction} direction`}. Open train details.`}
                      onClick={() => selectTrain(t.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          selectTrain(t.id)
                        }
                      }}
                      ref={getTrainRef(t.id)}
                    >
                      <circle cx={0} cy={0} r={hitRadius} fill="transparent" />
                      {/* A light car with a line-coloured roof stripe and a soft shadow, so
                          it reads as a vehicle and pops off its own track at every zoom.
                          The nose points along the direction of travel. */}
                      <rect x={-7.2} y={-2.2} width={16.8} height={7.2} rx={2.4} fill="var(--c-ink-deep)" opacity={0.18} />
                      <rect
                        x={-8.4}
                        y={-3.6}
                        width={16.8}
                        height={7.2}
                        rx={2.4}
                        fill="var(--c-surface)"
                        stroke="var(--c-ink)"
                        strokeOpacity={0.85}
                        strokeWidth={1.1}
                      />
                      <rect x={-8.4} y={-3.6} width={16.8} height={2.7} rx={2.2} fill={getLine(t.line)?.color ?? 'var(--c-accent)'} />
                      <rect x={-6.4} y={0.3} width={3.4} height={2.4} rx={0.8} fill="var(--c-ink)" opacity={0.5} />
                      <rect x={-0.9} y={0.3} width={3.4} height={2.4} rx={0.8} fill="var(--c-ink)" opacity={0.5} />
                      <circle cx={7.3} cy={1.5} r={1} fill="var(--c-warning)" />
                    </g>
                    )
                  })}
                </g>
              )}
              {layers.stations && (
                <g>
                  {stations.map((s) => {
                    const ratio = Math.min(1, (s.passengers ?? 0) / maxPassengers)
                    const r = stationRadius(s.passengers, maxPassengers)
                    const lineColor = s.lines.length > 0 ? getLine(s.lines[0])?.color : undefined
                    return (
                      <g
                        key={s.id}
                        className="station cursor-pointer"
                        data-testid="station"
                        data-station-id={s.id}
                        tabIndex={0}
                        role="button"
                        aria-label={`${s.name}, ${s.nameMr}. Open station details.`}
                        onClick={() => selectStation(s.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            selectStation(s.id)
                          }
                        }}
                      >
                        <circle cx={s.x} cy={s.y} r={hitRadius} fill="transparent" />
                        {arrivedStations.includes(s.id) && (
                          <circle
                            className="arrival-pulse"
                            cx={s.x}
                            cy={s.y}
                            r={r + 3.5}
                            fill="none"
                            stroke={lineColor ?? 'var(--c-accent)'}
                            strokeWidth={1.6}
                          />
                        )}
                        {s.interchange && <circle cx={s.x} cy={s.y} r={r + 2.5} fill="none" stroke="var(--c-ink-soft)" strokeWidth={1.2} />}
                        <circle cx={s.x} cy={s.y} r={r} fill="var(--c-accent)" fillOpacity={0.35 + 0.55 * ratio} stroke={lineColor ?? 'var(--c-ink-faint)'} strokeWidth={1.5} />
                      </g>
                    )
                  })}
                </g>
              )}
              {layers.names && (
                <g aria-hidden="true">
                  {labels.map((l) => (
                    <text
                      key={l.id}
                      x={l.x}
                      y={l.y + nameFont}
                      fontSize={nameFont}
                      fill="var(--c-ink-soft)"
                      stroke="var(--c-bg)"
                      strokeWidth={nameFont * 0.28}
                      style={{ paintOrder: 'stroke' }}
                    >
                      {labelName.get(l.id)}
                    </text>
                  ))}
                </g>
              )}
            </g>
            </g>
          </svg>
        )}

        <span id="map-key-hint" className="sr-only">
          Map. Arrow keys pan, plus and minus zoom, Home resets the view.
        </span>
      </div>

      {/* Floating controls: layer chips on the left, view buttons on the right. */}
      <div className="pointer-events-none absolute inset-x-2 top-2 z-10 flex flex-wrap items-start gap-1.5 md:flex-nowrap md:justify-between">
        <fieldset tabIndex={0} className="pointer-events-auto m-0 flex w-full min-w-0 flex-nowrap gap-1.5 overflow-x-auto border-0 p-0 md:w-auto md:flex-1">
          <legend className="sr-only">Map layers</legend>
          {LAYER_DEFS.map(({ key, label }) => (
            <label key={key} className={chipClass(layers[key])}>
              <input
                type="checkbox"
                checked={layers[key]}
                onChange={() => setLayers((l) => ({ ...l, [key]: !l[key] }))}
                className={chipInputClass}
              />
              {label}
            </label>
          ))}
        </fieldset>
        <div className="pointer-events-auto ml-auto flex shrink-0 items-center gap-1.5">
          <SimBadge />
          <button
            type="button"
            aria-label="Show train list"
            aria-pressed={rosterOpen}
            onClick={() => {
              const next = !rosterOpenRef.current
              rosterOpenRef.current = next
              setRosterOpen(next)
              if (next) {
                lastRosterKey.current = ''
                syncTrains(performance.now(), true)
              }
            }}
            className={iconBtnClass}
          >
            <List size={16} aria-hidden="true" />
          </button>
          <button type="button" aria-label="Zoom in" onClick={() => zoomAround(VIEW_CENTER, 1.3)} className={iconBtnClass}>
            <ZoomIn size={16} aria-hidden="true" />
          </button>
          <button type="button" aria-label="Zoom out" onClick={() => zoomAround(VIEW_CENTER, 1 / 1.3)} className={iconBtnClass}>
            <ZoomOut size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Reset view"
            onClick={() => { cancelFollow(); setView({ x: 0, y: 0, k: 1 }) }}
            className={iconBtnClass}
          >
            <Maximize size={16} aria-hidden="true" />
          </button>
        </div>
      </div>

      <MapLegend />
      <a
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noreferrer"
        className="absolute bottom-2 left-2 z-10 inline-flex min-h-10 items-center rounded-md border border-border bg-surface px-3 text-xs text-ink-soft hover:text-ink"
      >
        {mapData.credit}
      </a>

      {/* Bottom centre: replay and service notices above the time controls. */}
      <div className="pointer-events-none absolute inset-x-2 bottom-12 z-10 flex flex-col items-center gap-1.5 md:bottom-3">
        <div
          aria-label={`Scale: ${scaleBar.km} kilometres`}
          className="inline-flex items-center gap-1.5 rounded-full bg-surface/85 px-2.5 py-1 text-[10px] text-ink-soft shadow-sm sm:text-xs"
        >
          <span aria-hidden="true" className="block h-1.5 border-x-2 border-b border-ink-faint" style={{ width: `${scaleBar.px}px` }} />
          <span className="tnum">{scaleBar.km} km</span>
        </div>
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
        {followId !== null && (
          <div className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-accent bg-accent-soft px-3 py-1.5 text-xs shadow-sm">
            <span className="font-medium text-ink">Following {followId}</span>
            <button
              type="button"
              aria-label="Stop following"
              onClick={cancelFollow}
              className="cursor-pointer rounded p-0.5 text-ink-soft hover:text-ink"
            >
              <X size={12} aria-hidden="true" />
            </button>
          </div>
        )}
        {!hintDismissed && (
          <p className="pointer-events-none rounded-full bg-surface/85 px-3 py-1 text-xs text-ink-soft shadow-sm">
            <span className="hidden md:inline">Drag to pan, scroll to zoom.</span>
            <span className="md:hidden">Drag to pan, pinch to zoom.</span>
          </p>
        )}
        <div className="pointer-events-auto flex w-full flex-nowrap items-center justify-center gap-1 rounded-xl border border-border bg-surface/95 px-2 py-1.5 shadow-sm md:gap-2 md:px-3 md:py-2 lg:max-w-2xl">
          <label htmlFor="map-time-slider" className="text-[10px] font-medium text-ink-soft sm:text-xs">Time</label>
          <span className="tnum w-10 text-center text-xs font-semibold text-ink sm:w-12" aria-hidden="true">{timeLabel}</span>
          <input
            ref={sliderRef}
            id="map-time-slider"
            type="range"
            min={0}
            max={1439}
            step={1}
            value={sliderMinute}
            onChange={(e) => setTime(Number(e.target.value))}
            className="h-8 min-w-16 flex-1 cursor-pointer accent-accent sm:w-56 sm:flex-none"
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

      {rosterOpen && (
        <div data-testid="train-roster" className="absolute left-3 top-14 z-20 w-64 max-w-[calc(100%-24px)] overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
          <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
            <p className="text-xs font-semibold text-ink">Trains on the network</p>
            <button
              type="button"
              aria-label="Close train list"
              onClick={() => { rosterOpenRef.current = false; setRosterOpen(false) }}
              className="cursor-pointer rounded p-0.5 text-ink-soft hover:text-ink"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
          {roster.length === 0 ? (
            <p className="px-3 py-2 text-xs text-ink-soft">No trains are running right now.</p>
          ) : (
            <ul className="max-h-[50vh] overflow-y-auto p-1.5">
              {roster.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    aria-pressed={followId === t.id}
                    onClick={() => pickRosterTrain(t)}
                    className={`flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs ${followId === t.id ? 'bg-accent-soft' : 'hover:bg-surface-2'}`}
                  >
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: getLine(t.line)?.color ?? 'var(--c-accent)' }} aria-hidden="true" />
                    <span className="tnum shrink-0 font-semibold text-ink">{t.id}</span>
                    <span className="ml-auto truncate text-ink-soft">
                      {t.status === 'stopped'
                        ? `At ${t.stationId === null ? '—' : labelName.get(t.stationId) ?? t.stationId}`
                        : `to ${t.nextStationId === null ? '—' : labelName.get(t.nextStationId) ?? t.nextStationId}`}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {selected !== null && (
        <div className="absolute right-3 top-14 z-20 w-64 max-w-[calc(100%-24px)] rounded-xl border border-border bg-surface p-3 shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate font-semibold text-ink">{selected.name}</p>
              <p className="truncate text-sm text-ink-soft" lang="mr">{selected.nameMr}</p>
            </div>
            <button
              type="button"
              aria-label="Close station details"
              onClick={() => setSelectedId(null)}
              className="cursor-pointer rounded p-1 text-ink-soft hover:text-ink"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="mt-2">
            <LineBadges lines={selected.lines} />
          </div>
          <dl className="mt-2 flex flex-col gap-1 text-sm">
            <div className="flex justify-between gap-2">
              <dt className="text-ink-soft">Passengers</dt>
              <dd className="tnum text-ink">{selected.passengers === null ? '—' : fmtNumber(selected.passengers)}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-ink-soft">Power</dt>
              <dd className="tnum text-ink">{selected.power_kw === null ? '—' : `${fmtNumber(selected.power_kw)} kW`}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-ink-soft">Interchange</dt>
              <dd className="text-ink">{selected.interchange ? 'Yes' : 'No'}</dd>
            </div>
          </dl>
          <Link to={`/stations/${selected.id}`} className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-accent-text hover:underline">
            Open station <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
      )}

      {trainPanel !== null && (
        <div data-testid="train-panel" className="absolute right-3 top-14 z-20 w-64 max-w-[calc(100%-24px)] rounded-xl border border-border bg-surface p-3 shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate font-semibold text-ink">{trainPanel.id}</p>
              <p className="truncate text-sm text-ink-soft">
                {trainPanel.status === 'stopped' ? 'At a station' : 'Moving'}
              </p>
            </div>
            <button
              type="button"
              aria-label="Close train details"
              onClick={() => showTrainPanel(null)}
              className="cursor-pointer rounded p-1 text-ink-soft hover:text-ink"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <dl className="mt-2 flex flex-col gap-1 text-sm">
            <div className="flex justify-between gap-2">
              <dt className="text-ink-soft">Line</dt>
              <dd className="text-ink">{getLine(trainPanel.line)?.name ?? trainPanel.line}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-ink-soft">Direction</dt>
              <dd className="text-ink">{directionLabel(trainPanel)}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-ink-soft">Next station</dt>
              <dd className="text-ink">
                {trainPanel.nextStationId === null ? '—' : labelName.get(trainPanel.nextStationId) ?? trainPanel.nextStationId}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-ink-soft">Load</dt>
              <dd className="tnum text-ink">{panelLoad === null ? '—' : `${fmtNumber(panelLoad)} / ${fmtNumber(ticketsPerTrain)}`}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-ink-soft">Arrival</dt>
              <dd className="tnum text-ink">{trainPanel.nextArrival === null ? '—' : formatIndiaTime(trainPanel.nextArrival)}</dd>
            </div>
          </dl>
          <div className="mt-3 flex items-center gap-2">
            <Button size="sm" variant={followId === trainPanel.id ? 'primary' : 'secondary'} onClick={() => toggleFollow(trainPanel.id)}>
              <Crosshair size={12} aria-hidden="true" /> {followId === trainPanel.id ? 'Stop following' : 'Follow'}
            </Button>
            {trainPanel.nextStationId !== null && (
              <Link to={`/stations/${trainPanel.nextStationId}`} className="inline-flex items-center gap-1 text-sm font-medium text-accent-text hover:underline">
                Open station <ArrowRight size={14} aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  )
}