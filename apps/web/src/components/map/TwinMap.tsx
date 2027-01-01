import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { useAuth } from '../../auth'
import { departuresAt, getLine, getLines, mapData, positionAt, trainLoadFraction, trainsAt, type LineId, type Train } from '@twin/shared'
import { apiFetch, describeError, type ApiSettings, type ApiStation } from '../../lib/api'
import { Button } from '../ui/Button'
import { LineBadges } from '../ui/LineBadge'
import { ErrorState, LoadingState } from '../ui/States'
import { ArrowRight, Crosshair, List, Maximize, Moon, Pause, Play, Sun, X, ZoomIn, ZoomOut } from 'lucide-react'
import { formatIndiaTime, indiaMinuteOfDay, instantAtIndiaMinute, isIndiaNight } from '../../lib/time'
import { nightFactorAt } from '../../lib/daylight'
import { fmtNumber, minuteToLabel, trackFill } from '../../lib/format'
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

/** Bounding box of the whole metro network in map units; the initial view fits it. */
const NETWORK_BBOX = (() => {
  const pts = getLines().flatMap((l) => l.points.map((p) => [p[0], p[1]] as [number, number]))
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }
})()

/**
 * The view that fits the whole network with a little breathing room. With `slice`
 * the visible world rectangle is (box.w / (svgScale * k), box.h / (svgScale * k))
 * centred on the viewBox centre, so the fit divides both by that size.
 */
/**
 * The floating overlays (chip row on top, time panel and notices below) cover
 * the edges of the map, so the opening fit keeps the network inside the band
 * between them. `side` keeps the east/west ends clear of the screen edges.
 */
interface FitInsets { top: number; bottom: number; side: number }

function fitView(box: { w: number; h: number }, insets: FitInsets = { top: 0, bottom: 0, side: 0 }): ViewState {
  if (box.w <= 0 || box.h <= 0) return { x: 0, y: 0, k: 1 }
  const [, , vbW, vbH] = mapData.viewBox
  const s0 = Math.max(box.w / vbW, box.h / vbH)
  const pad = 1.07
  const bw = NETWORK_BBOX.maxX - NETWORK_BBOX.minX
  const bh = NETWORK_BBOX.maxY - NETWORK_BBOX.minY
  const w = Math.max(box.w - insets.side * 2, box.w * 0.4)
  const h = Math.max(box.h - insets.top - insets.bottom, box.h * 0.4)
  const k = clampZoom(Math.min(w / (s0 * bw * pad), h / (s0 * bh * pad)))
  const cx = (NETWORK_BBOX.minX + NETWORK_BBOX.maxX) / 2
  const cy = (NETWORK_BBOX.minY + NETWORK_BBOX.maxY) / 2
  // The centre of the inset band sits above or below the svg centre when the
  // top and bottom overlays differ, so the fit aims at that centre instead.
  const y = VIEW_CENTER.y + (insets.top - insets.bottom) / (2 * s0) - k * cy
  return { x: VIEW_CENTER.x - k * cx, y, k }
}

const isPhone = typeof window !== 'undefined' && window.matchMedia?.('(max-width: 768px)').matches === true

/**
 * Smallest on-screen size of a symbol, in pixels, so nothing vanishes on a phone.
 * Phones get smaller dots so they sit inside the line instead of covering it, and
 * the train rectangle stays clearly longer than a station circle.
 */
const MARK_MIN = { station: isPhone ? 4 : 5.5, train: isPhone ? 12 : 15, sensor: isPhone ? 5 : 6 }

const LAYER_DEFS: { key: keyof MapLayers; label: string; color: string }[] = [
  { key: 'roads', label: 'Roads', color: 'var(--c-ink-soft)' },
  { key: 'water', label: 'Water', color: 'var(--c-water)' },
  { key: 'stations', label: 'Stations', color: 'var(--c-accent)' },
  { key: 'trains', label: 'Trains', color: 'var(--c-line-orange)' },
  { key: 'sensors', label: 'Sensors', color: 'var(--c-warning)' },
  { key: 'names', label: 'Station names', color: 'var(--c-ink-faint)' },
]

/** The chip's small symbol, drawn the way the layer itself appears on the map. */
function LayerGlyph({ layer }: { layer: keyof MapLayers }) {
  const cls = 'h-3.5 w-3.5 shrink-0 opacity-40 transition-opacity peer-checked:opacity-100'
  switch (layer) {
    case 'roads':
      return (
        <svg viewBox="0 0 14 14" aria-hidden="true" className={cls}>
          <line x1="2.5" y1="11.5" x2="11.5" y2="2.5" stroke="var(--c-ink-soft)" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      )
    case 'water':
      return (
        <svg viewBox="0 0 14 14" aria-hidden="true" className={cls}>
          <path
            d="M1.8 9.2 Q2.4 4.2 6.2 5.4 Q8.4 2.6 11 5.2 Q13 7 10.6 9.4 Q8.8 11.8 5.4 10.8 Q3 12 1.8 9.2 Z"
            fill="var(--c-water)"
            stroke="var(--c-ink-faint)"
            strokeOpacity="0.25"
            strokeWidth="1"
          />
        </svg>
      )
    case 'stations':
      return (
        <svg viewBox="0 0 14 14" aria-hidden="true" className={cls}>
          <circle cx="7" cy="7" r="4.2" fill="var(--c-accent)" fillOpacity="0.85" stroke="var(--c-ink-faint)" strokeWidth="1.2" />
        </svg>
      )
    case 'trains':
      return (
        <svg viewBox="0 0 14 14" aria-hidden="true" className={cls}>
          <rect x="1.5" y="4" width="11" height="6" rx="2" fill="var(--c-surface)" stroke="var(--c-ink)" strokeWidth="1.2" />
          <rect x="3" y="6.2" width="8" height="1.8" rx="0.9" fill="var(--c-line-orange)" />
        </svg>
      )
    case 'sensors':
      return (
        <svg viewBox="0 0 14 14" aria-hidden="true" className={cls}>
          <rect x="3.6" y="3.6" width="6.8" height="6.8" fill="var(--c-warning)" transform="rotate(45 7 7)" />
        </svg>
      )
    case 'names':
      return (
        <svg viewBox="0 0 14 14" aria-hidden="true" className={cls}>
          <text x="7" y="11" textAnchor="middle" fontSize="10" fontWeight="700" fill="var(--c-ink-soft)">Aa</text>
        </svg>
      )
  }
}

const chipClass = (active: boolean): string =>
  active
    ? 'inline-flex h-9 shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-full border border-accent bg-accent-soft px-3 text-xs font-medium text-ink'
    : 'inline-flex h-9 shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-full border border-border bg-surface/95 px-3 text-xs font-medium text-ink-soft hover:text-ink'

/**
 * The chip's dot is the real checkbox: visible, focusable, keyboard-operable.
 * Its checked colour is the layer's own map colour, set per chip via the --chip variable.
 */
const chipInputClass =
  'peer h-3.5 w-3.5 shrink-0 cursor-pointer appearance-none rounded border border-ink-faint bg-surface transition-colors checked:border-(--chip) checked:bg-(--chip)'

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

/** The motion trail: how far back behind the train the comet streak reaches, in km. */
const TRAIL_KM = 2.6
const TRAIL_STEP_KM = 0.32

/**
 * The path a train has just travelled, as two polylines: a long faint streak and
 * a short bright one at its tail. Reading direction and speed at a glance — the
 * trail is where the train has been, so it always trails the nose.
 */
function trailPoints(train: Train): [string, string] {
  const line = getLine(train.line)
  if (line === undefined || line.points.length === 0) return ['', '']
  const total = line.points[line.points.length - 1][2]
  const sign = train.direction === 'up' ? 1 : -1
  const outer: string[] = []
  const inner: string[] = []
  for (let i = 1; i * TRAIL_STEP_KM <= TRAIL_KM; i += 1) {
    const km = train.km - sign * i * TRAIL_STEP_KM
    if (km < 0 || km > total) break
    const p = positionAt(train.line, km)
    outer.push(`${p.x},${p.y}`)
    if (i * TRAIL_STEP_KM <= TRAIL_KM / 3) inner.push(`${p.x},${p.y}`)
  }
  return [outer.join(' '), inner.join(' ')]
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
  const phoneSliderRef = useRef<HTMLInputElement | null>(null)
  const topBarRef = useRef<HTMLDivElement | null>(null)
  const bottomBarRef = useRef<HTMLDivElement | null>(null)
  const insetRef = useRef<FitInsets>({ top: 0, bottom: 0, side: 12 })
  const [box, setBox] = useState({ w: 0, h: 0 })
  const atRef = useRef<number>(startReplay ? instantAtIndiaMinute(new Date(), REPLAY_MINUTE).getTime() : Date.now())
  const modeRef = useRef<PlaybackMode>(mode)
  const speedRef = useRef<Speed>(speed)
  const trainEls = useRef(new Map<string, SVGGElement>())
  const trainRefCbs = useRef(new Map<string, (el: SVGGElement | null) => void>())
  /** Comet trail behind each train: a wide halo in the line colour plus a bright core. */
  const trailPairs = useRef(new Map<string, { halo: SVGPolylineElement | null; core: SVGPolylineElement | null }>())
  const trailRefCbs = useRef(new Map<string, (el: SVGPolylineElement | null) => void>())
  const lastTrains = useRef<Train[]>([])
  const lastLabelUpdate = useRef(-Number.MAX_VALUE)
  const lastTrainKey = useRef('')
  const trainPanelRef = useRef<Train | null>(null)
  const lastPanelKey = useRef('')
  const lastArrivedKey = useRef('')
  const movedRef = useRef(false)
  const fittedRef = useRef(false)
  /** Zoom level of the opening whole-network fit; label tiers are relative to it. */
  const fitKRef = useRef(0)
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

  // The map can render inside the public landing page teaser (as the 3D
  // fallback), so session-only endpoints stay disabled for anonymous visitors.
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
  const selected = stations.find((s) => s.id === selectedId) ?? null
  const maxPassengers = Math.max(1, ...stations.map((s) => s.passengers ?? 0))

  const [vbX, vbY, vbW, vbH] = mapData.viewBox

  // The screen scale of the viewBox with `slice`, so labels keep a constant on-screen
  // size and the map covers its container without letterboxing.
  useLayoutEffect(() => {
    const el = wrapRef.current
    if (el === null) return
    const measure = () => {
      const next = { w: el.clientWidth, h: el.clientHeight }
      setBox(next)
      // The overlays float over the map: the opening fit must keep the network
      // in the band between them, so their real heights are measured here.
      const topH = topBarRef.current?.getBoundingClientRect().height ?? 0
      const botBar = bottomBarRef.current
      const botH = botBar?.getBoundingClientRect().height ?? 0
      const botOffset = botBar ? parseFloat(getComputedStyle(botBar).bottom) || 0 : 0
      insetRef.current = { top: topH + 8, bottom: botH + botOffset + 8, side: 12 }
      // The first real measurement sets the opening view: the whole network,
      // framed with a little breathing room, whatever the screen shape.
      if (!fittedRef.current && next.w > 0 && next.h > 0) {
        fittedRef.current = true
        const initial = fitView(next, insetRef.current)
        fitKRef.current = initial.k
        setView(initial)
      }
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
  const svgScale = box.w > 0 && box.h > 0 ? Math.max(box.w / vbW, box.h / vbH) : 1
  /** The world rectangle on screen right now, so station names never clip at the
   *  edges of the viewport (the viewBox alone is wider than what shows). */
  const visibleWorld = useMemo(() => {
    if (box.w <= 0 || box.h <= 0 || view.k <= 0) return undefined
    const pxPerUnit = svgScale * view.k
    const vx = VIEW_CENTER.x - box.w / (2 * svgScale)
    const vy = VIEW_CENTER.y - box.h / (2 * svgScale)
    return {
      x: (vx - view.x) / view.k,
      y: (vy - view.y) / view.k,
      width: box.w / pxPerUnit,
      height: box.h / pxPerUnit,
    }
  }, [box.w, box.h, view.x, view.y, view.k, svgScale])
  const nameFont = labelFont(svgScale, view.k)
  /** Scale that keeps a symbol of `worldSize` map units at least `minPx` pixels on screen. */
  const markScale = (worldSize: number, minPx: number): number =>
    Math.max(1, minPx / Math.max(0.0001, worldSize * svgScale * view.k))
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
  // Zoom tiers: at the opening whole-network zoom only hubs carry names —
  // interchanges, line termini and the busiest stations — and more names appear
  // as the visitor zooms in, so phone screens never pile names over each other.
  const labelStations = useMemo(() => {
    const base = fitKRef.current > 0 ? fitKRef.current : view.k
    const ratio = view.k / base
    if (ratio >= 3.2) return stations
    const termini = new Set<string>()
    for (const line of getLines()) {
      if (line.stations.length > 0) {
        termini.add(line.stations[0].id)
        termini.add(line.stations[line.stations.length - 1].id)
      }
    }
    const ranked = [...stations].sort((a, b) => (b.passengers ?? 0) - (a.passengers ?? 0))
    const topCount = ratio >= 1.6 ? 10 : 4
    const keep = new Set(ranked.slice(0, topCount).map((s) => s.id))
    return stations.filter((s) => s.interchange || termini.has(s.id) || keep.has(s.id))
  }, [stations, view.k])
  const labelBounds = visibleWorld ?? { x: vbX, y: vbY, width: vbW, height: vbH }
  const labels = useMemo(
    () => placeStationLabels(labelStations, maxPassengers, nameFont, labelBounds),
    [labelStations, maxPassengers, nameFont, labelBounds],
  )
  const labelName = useMemo(() => new Map(stations.map((s) => [s.id, s.name])), [stations])
  /** Night factor for the map veil: 0 in full day, 1 in full night. */
  const night = nightFactorAt(sliderMinute / 60)
  /** Next departures from the selected station, soonest first. */
  const nextDepartures = selected === null ? [] : departuresAt(selected.id, new Date(atRef.current), 3)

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
      // The trail follows the train in the same frame loop, through refs, so the
      // comet stays glued to the car without a single React re-render.
      const pair = trailPairs.current.get(t.id)
      if (pair !== undefined) {
        const [halo, core] = trailPoints(t)
        pair.halo?.setAttribute('points', halo)
        pair.core?.setAttribute('points', core)
      }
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
    const els = [sliderRef.current, phoneSliderRef.current].filter((el): el is HTMLInputElement => el !== null)
    const offs = els.map((el) => {
      const onNative = () => setTime(Number(el.value))
      el.addEventListener('input', onNative)
      el.addEventListener('change', onNative)
      return () => {
        el.removeEventListener('input', onNative)
        el.removeEventListener('change', onNative)
      }
    })
    return () => {
      for (const off of offs) off()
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

  /** Ref for one of a train's two trail strokes; the pair is created on first use. */
  const getTrailRef = (id: string, slot: 'halo' | 'core') => {
    const key = `${slot}:${id}`
    let cb = trailRefCbs.current.get(key)
    if (cb === undefined) {
      cb = (el: SVGPolylineElement | null) => {
        const pair = trailPairs.current.get(id) ?? { halo: null, core: null }
        pair[slot] = el
        trailPairs.current.set(id, pair)
      }
      trailRefCbs.current.set(key, cb)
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
    else if (e.key === 'Home' || e.key === '0') setView(fitView(box, insetRef.current))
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
                    <g key={i}>
                      {/* A darker, wider casing under every stroke so roads read as raised
                          lines instead of flat grey sketches. The fill ink deepens with the
                          road class, so the street grid has a value hierarchy like a real
                          basemap instead of one flat grey sketch. */}
                      <path
                        d={road.d}
                        fill="none"
                        stroke="var(--c-ink-deep)"
                        strokeOpacity={0.12}
                        strokeWidth={(road.class === 'major' ? 2.8 : road.class === 'primary' ? 1.8 : 1.1) + 2}
                        strokeLinecap="round"
                      />
                      <path
                        d={road.d}
                        fill="none"
                        stroke={road.class === 'secondary' ? 'var(--c-ink-faint)' : 'var(--c-ink-soft)'}
                        strokeOpacity={road.class === 'major' ? 0.85 : road.class === 'primary' ? 0.6 : 0.42}
                        strokeWidth={road.class === 'major' ? 2.8 : road.class === 'primary' ? 1.8 : 1.1}
                        strokeLinecap="round"
                      />
                    </g>
                  ))}
                </g>
              )}
              {layers.water && (
                <g>
                  {mapData.water.map((w, i) =>
                    w.kind === 'lake' ? (
                      <path key={i} d={w.d} fill="var(--c-water)" stroke="var(--c-ink-faint)" strokeOpacity={0.22} strokeWidth={1.2} />
                    ) : (
                      <path key={i} d={w.d} fill="none" stroke="var(--c-water)" strokeWidth={3.2} strokeLinecap="round" />
                    ),
                  )}
                </g>
              )}
              {/* Night veil over the basemap only: the metro lines, stations and
                  labels stay bright so the map still reads after dark. The
                  strength comes from --map-night-veil so the dark theme, which is
                  already dim, does not go black. */}
              {night > 0.02 && (
                <rect
                  data-testid="map-night"
                  x={vbX - vbW}
                  y={vbY - vbH}
                  width={vbW * 3}
                  height={vbH * 3}
                  fill="#0a1330"
                  style={{ opacity: `calc(var(--map-night-veil, 0.42) * ${night.toFixed(3)})` }}
                  pointerEvents="none"
                />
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
                    <g key={site.id} transform={`translate(${site.x} ${site.y}) scale(${markScale(8, MARK_MIN.sensor)})`}>
                      <rect x={-4} y={-4} width={8} height={8} fill="var(--c-warning)" transform="rotate(45)" />
                    </g>
                  ))}
                </g>
              )}
              {layers.trains && (
                <g>
                  {/* The trail group sits under the car glyphs: a wide halo in the line
                      colour and a bright core, so a moving train leaves a readable
                      comet that shows where it came from and how fast it runs. */}
                  {trainIds.map((t) => (
                    <g key={`trail-${t.id}`} data-testid="train-trail" data-trail-id={t.id} pointerEvents="none">
                      <polyline
                        ref={getTrailRef(t.id, 'halo')}
                        fill="none"
                        stroke={getLine(t.line)?.color ?? 'var(--c-accent)'}
                        strokeWidth={8.5}
                        strokeOpacity={0.3}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <polyline
                        ref={getTrailRef(t.id, 'core')}
                        fill="none"
                        stroke="var(--c-surface)"
                        strokeWidth={2.6}
                        strokeOpacity={0.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </g>
                  ))}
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
                          The nose points along the direction of travel; the whole glyph is
                          scaled up when zoomed far out so it never becomes a speck. */}
                      <g transform={`scale(${markScale(16.8, MARK_MIN.train)})`}>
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
                        {/* Station glyphs are scaled up when the map is zoomed far out, so a
                            small station never collapses below MARK_MIN.station pixels. */}
                        <g transform={`translate(${s.x} ${s.y}) scale(${markScale(r, MARK_MIN.station)})`}>
                          {arrivedStations.includes(s.id) && (
                            <circle
                              className="arrival-pulse"
                              cx={0}
                              cy={0}
                              r={r + 3.5}
                              fill="none"
                              stroke={lineColor ?? 'var(--c-accent)'}
                              strokeWidth={1.6}
                            />
                          )}
                          {s.interchange && <circle cx={0} cy={0} r={r + 2.5} fill="none" stroke="var(--c-ink-soft)" strokeWidth={1.2} />}
                          <circle cx={0} cy={0} r={r} fill="var(--c-accent)" fillOpacity={0.35 + 0.55 * ratio} stroke={lineColor ?? 'var(--c-ink-faint)'} strokeWidth={1.5} />
                        </g>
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
      <div ref={topBarRef} className="pointer-events-none absolute inset-x-2 top-2 z-10 flex flex-wrap items-start gap-1.5 md:flex-nowrap md:justify-between">
        <fieldset tabIndex={0} className="chip-scroll pointer-events-auto m-0 flex w-full min-w-0 flex-nowrap gap-1.5 overflow-x-auto border-0 p-0 md:w-auto md:flex-1">
          <legend className="sr-only">Map layers</legend>
          {LAYER_DEFS.map(({ key, label, color }) => (
            <label key={key} className={chipClass(layers[key])} style={{ ['--chip' as string]: color }}>
              <input
                type="checkbox"
                checked={layers[key]}
                onChange={() => setLayers((l) => ({ ...l, [key]: !l[key] }))}
                className={chipInputClass}
              />
              <LayerGlyph layer={key} />
              {label}
            </label>
          ))}
        </fieldset>
        <div className="pointer-events-auto ml-auto flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            title={night > 0.5 ? 'Show 12:00, full day' : 'Show 21:30, night'}
            aria-label={night > 0.5 ? 'Show the city in full day' : 'Show the city at night'}
            onClick={() => setTime(night > 0.5 ? 720 : 1290)}
            className={iconBtnClass}
          >
            {night > 0.5 ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
          </button>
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
            onClick={() => { cancelFollow(); setView(fitView(box, insetRef.current)) }}
            className={iconBtnClass}
          >
            <Maximize size={16} aria-hidden="true" />
          </button>
        </div>
      </div>

      {!isPhone && <MapLegend />}
      {!isPhone && (
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
          className="absolute bottom-2 left-2 z-10 inline-flex min-h-10 items-center rounded-md border border-border bg-surface px-3 text-xs text-ink-soft hover:text-ink"
        >
          {mapData.credit}
        </a>
      )}

      {/* Bottom centre: replay and service notices above the time controls. */}
      <div ref={bottomBarRef} className="pointer-events-none absolute inset-x-2 bottom-[8.75rem] z-10 flex flex-col items-center gap-1.5 md:bottom-3">
        {isPhone && !hintDismissed && (
          <p className="pointer-events-none rounded-full bg-surface/85 px-3 py-1 text-xs text-ink-soft shadow-sm">Drag to pan, pinch to zoom.</p>
        )}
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
        {!isPhone && !hintDismissed && (
          <p className="pointer-events-none rounded-full bg-surface/85 px-3 py-1 text-xs text-ink-soft shadow-sm">Drag to pan, scroll to zoom.</p>
        )}
        {!isPhone && (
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
        )}
      </div>

      {/* Phones: the control strip wraps into tidy rows — time controls first, then legend and credit — so nothing is ever clipped off the edge. */}
      {isPhone && (
      <div className="pointer-events-none absolute inset-x-1 bottom-2 z-10 flex flex-wrap items-center gap-1.5">
        <div className="pointer-events-auto flex shrink-0 items-center gap-1 rounded-xl border border-border bg-surface/95 px-2 py-1.5 shadow-sm">
          <label htmlFor="map-time-slider-p" className="text-[10px] font-medium text-ink-soft">Time</label>
          <span className="tnum w-9 text-center text-xs font-semibold text-ink" aria-hidden="true">{timeLabel}</span>
          <input
            ref={phoneSliderRef}
            id="map-time-slider-p"
            type="range"
            min={0}
            max={1439}
            step={1}
            value={sliderMinute}
            onChange={(e) => setTime(Number(e.target.value))}
            style={{ background: trackFill(sliderMinute / 1439) }}
            className="day-slider w-24 cursor-pointer"
          />
          <Button variant={mode === 'playing' ? 'secondary' : 'primary'} size="sm" aria-label="Play" onClick={() => setMode('playing')}>
            <Play size={12} aria-hidden="true" />
          </Button>
          <Button variant={mode === 'playing' ? 'primary' : 'secondary'} size="sm" aria-label="Pause" onClick={() => setMode('paused')}>
            <Pause size={12} aria-hidden="true" />
          </Button>
          <select
            aria-label="Speed"
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value) as Speed)}
            className="h-8 w-14 cursor-pointer rounded-lg border border-border-strong bg-surface px-1 text-xs text-ink"
          >
            <option value={1}>1x</option>
            <option value={10}>10x</option>
            <option value={60}>60x</option>
          </select>
          <Button variant={mode === 'live' ? 'primary' : 'secondary'} size="sm" onClick={goLive}>Live</Button>
        </div>
        <MapLegend className="shrink-0" />
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-10 shrink-0 items-center rounded-md border border-border bg-surface px-3 text-xs text-ink-soft hover:text-ink"
        >
          {mapData.credit}
        </a>
      </div>
      )}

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
                    className={`flex w-full cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 text-left text-xs ${followId === t.id ? 'bg-accent-soft' : 'hover:bg-surface-2'}`}
                  >
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: getLine(t.line)?.color ?? 'var(--c-accent)' }} aria-hidden="true" />
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="tnum font-semibold text-ink">{t.id}</span>
                      <span className="text-ink-soft">
                        {t.status === 'stopped'
                          ? `At ${t.stationId === null ? '—' : labelName.get(t.stationId) ?? t.stationId}`
                          : `to ${t.nextStationId === null ? '—' : labelName.get(t.nextStationId) ?? t.nextStationId}`}
                      </span>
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
          {nextDepartures.length > 0 && (
            <div className="mt-2 border-t border-border pt-2">
              <p className="text-sm text-ink-soft">Next departures</p>
              <ul className="mt-1 flex flex-col gap-1 text-sm">
                {nextDepartures.map((d, i) => (
                  <li key={`${d.line}-${d.towards}-${d.time}-${i}`} className="flex justify-between gap-2">
                    <span className="min-w-0 truncate text-ink">
                      {getLine(d.line)?.name ?? d.line} → {d.towards}
                    </span>
                    <span className="tnum shrink-0 text-ink-soft">{formatIndiaTime(d.time)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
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