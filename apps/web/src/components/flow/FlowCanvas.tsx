import { useEffect, useMemo, useRef, useState } from 'react'
import { getLine, getLines, getStations, mapData, routeLegs, trainsAt } from '@twin/shared'
import type { Line, LineId, Station, StationOnLine } from '@twin/shared'
import { formatIndiaTime, instantAtIndiaMinute } from '../../lib/time'
import type { ApiFlow } from '../../lib/api'

/** The accessible name of the map; the page and the tests refer to this string. */
export const FLOW_MAP_LABEL =
  'Map of Nagpur showing passenger flow between stations. Glowing dots travel the metro lines, station circles pulse with entries and exits, and train colour shows how full each train runs.'

/** Simulated minutes per real second while the day plays: a full day in 3 minutes. */
const SIM_MIN_PER_SEC = 8

/** Dots per journey pair at most; the busiest pair gets this many travellers. */
const MAX_PAIR_DOTS = 70

/** Ambient dots per line per direction, so the lines always breathe. */
const AMBIENT_DOTS = 150

/**
 * The colour of a passenger dot shows the direction of travel: up-line and
 * down-line. Deliberately not the line colours, so the dots never blend
 * into the tracks they ride.
 */
export const DIR_UP_COLOR = '#e11d48'
export const DIR_DOWN_COLOR = '#7c3aed'

const TAU = Math.PI * 2

const VIEW_W = mapData.viewBox[2]
const VIEW_H = mapData.viewBox[3]

interface Pt {
  x: number
  y: number
}

/** A polyline with cumulative arc lengths, so dots move at a constant speed. */
interface Route {
  pts: Pt[]
  cum: number[]
  total: number
}

interface Dot {
  route: Route
  dist: number
  /** Map units per second along the route. */
  speed: number
  /** Sprite size in map units. */
  size: number
  color: string
  /** Seconds the dot waits at its origin before setting off again. */
  wait: number
  /** Ambient dots loop forever; journey dots pause between runs. */
  loop: boolean
}

interface Palette {
  ink: string
  inkFaint: string
  surface: string
  borderStrong: string
  water: string
  accent: string
}

interface Scene {
  dots: Dot[]
  /** Train id to sold fraction; trains without recorded sales are empty. */
  loads: Map<string, number>
  /** Station id to entries plus exits. */
  activity: Map<string, number>
  maxActivity: number
  /** Stations whose name is drawn on the map. */
  labels: Station[]
  sprites: Map<string, HTMLCanvasElement>
  palette: Palette
}

interface FlowCanvasProps {
  flow: ApiFlow
  /** The Pause button: freezes dots, trains, pulses and the clock. */
  paused: boolean
  /** The Play button: the day plays by itself. */
  playing: boolean
  /** The minute of the India day (0–1439) the map starts from. */
  minute: number
  /** Called when the simulated hour changes, so the page can follow along. */
  onHourChange: (hour: number) => void
}

/** Reads a CSS custom property, with a fallback for jsdom and odd themes. */
function cssVar(name: string, fallback: string): string {
  if (typeof window === 'undefined' || typeof getComputedStyle !== 'function') return fallback
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return value === '' ? fallback : value
}

function readPalette(): Palette {
  return {
    ink: cssVar('--c-ink', '#241a12'),
    inkFaint: cssVar('--c-ink-faint', '#8a7a68'),
    surface: cssVar('--c-surface', '#fffdfa'),
    borderStrong: cssVar('--c-border-strong', '#d8cbb8'),
    water: cssVar('--c-water', '#a8cbe8'),
    accent: cssVar('--c-accent', '#c2410c'),
  }
}

/** A stable pseudo-random in [0, 1) from a string, so pulses do not sync up. */
function hash01(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return ((h >>> 0) % 10000) / 10000
}

// ---------------------------------------------------------------------------
// Geometry: the station graph and the routes between stations
// ---------------------------------------------------------------------------

const neighbors = new Map<string, { to: string; line: LineId }[]>()

function addEdge(from: string, to: string, line: LineId): void {
  const list = neighbors.get(from)
  if (list === undefined) neighbors.set(from, [{ to, line }])
  else list.push({ to, line })
}

for (const line of getLines()) {
  const sts = line.stations
  for (let i = 0; i + 1 < sts.length; i++) {
    addEdge(sts[i].id, sts[i + 1].id, line.id)
    addEdge(sts[i + 1].id, sts[i].id, line.id)
  }
}

/** The station hops between two stations, each with the line it rides, via BFS. */
function findPath(from: string, to: string): { line: LineId; from: string; to: string }[] | null {
  if (from === to) return []
  const prev = new Map<string, { node: string; edge: { to: string; line: LineId } }>()
  const queue = [from]
  const seen = new Set([from])
  while (queue.length > 0) {
    const node = queue.shift() as string
    if (node === to) {
      const path: { line: LineId; from: string; to: string }[] = []
      let cur = to
      while (prev.get(cur) !== undefined) {
        const step = prev.get(cur) as { node: string; edge: { to: string; line: LineId } }
        path.unshift({ line: step.edge.line, from: step.node, to: cur })
        cur = step.node
      }
      return path
    }
    for (const edge of neighbors.get(node) ?? []) {
      if (!seen.has(edge.to)) {
        seen.add(edge.to)
        prev.set(edge.to, { node, edge })
        queue.push(edge.to)
      }
    }
  }
  return null
}

/** The polyline of one line between two of its stations, in travel order. */
function segmentPoints(line: Line, fromSt: StationOnLine, toSt: StationOnLine): Pt[] {
  const ascending = fromSt.km < toSt.km
  const lo = Math.min(fromSt.km, toSt.km)
  const hi = Math.max(fromSt.km, toSt.km)
  const pts: Pt[] = []
  for (const [x, y, km] of line.points) {
    if (km >= lo && km <= hi) pts.push({ x, y })
  }
  if (!ascending) pts.reverse()
  // The station coordinates anchor the ends of the slice, even if the track
  // polyline and the station data ever disagree by a hair.
  const start = { x: fromSt.x, y: fromSt.y }
  const end = { x: toSt.x, y: toSt.y }
  if (pts.length === 0 || Math.hypot(pts[0].x - start.x, pts[0].y - start.y) > 0.5) pts.unshift(start)
  if (pts.length === 0 || Math.hypot(pts[pts.length - 1].x - end.x, pts[pts.length - 1].y - end.y) > 0.5) pts.push(end)
  return pts
}

function makeRoute(pts: Pt[]): Route | null {
  if (pts.length < 2) return null
  const cum = [0]
  let total = 0
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
    cum.push(total)
  }
  return total > 0 ? { pts, cum, total } : null
}

/** The full route between two stations, riding the metro lines themselves. */
function buildRoute(fromId: string, toId: string): Route | null {
  const path = findPath(fromId, toId)
  if (path === null) return null
  const pts: Pt[] = []
  for (const seg of path) {
    const line = getLine(seg.line)
    if (line === undefined) return null
    const fromSt = line.stations.find((s) => s.id === seg.from)
    const toSt = line.stations.find((s) => s.id === seg.to)
    if (fromSt === undefined || toSt === undefined) return null
    for (const p of segmentPoints(line, fromSt, toSt)) {
      const last = pts[pts.length - 1]
      if (last === undefined || Math.hypot(p.x - last.x, p.y - last.y) > 0.01) pts.push(p)
    }
  }
  return makeRoute(pts)
}

/** The point `dist` units along the route. */
function positionAt(route: Route, dist: number): Pt {
  const { cum, pts } = route
  let lo = 0
  let hi = cum.length - 1
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1
    if (cum[mid] <= dist) lo = mid
    else hi = mid
  }
  const span = cum[hi] - cum[lo] || 1
  const u = Math.max(0, Math.min(1, (dist - cum[lo]) / span))
  return { x: pts[lo].x + (pts[hi].x - pts[lo].x) * u, y: pts[lo].y + (pts[hi].y - pts[lo].y) * u }
}

// ---------------------------------------------------------------------------
// Sprites and the static basemap
// ---------------------------------------------------------------------------

/** A pre-rendered glowing dot, so thousands of dots cost one drawImage each. */
function makeSprite(color: string): HTMLCanvasElement {
  const sprite = document.createElement('canvas')
  sprite.width = 48
  sprite.height = 48
  const ctx = sprite.getContext('2d')
  if (ctx !== null) {
    const gradient = ctx.createRadialGradient(24, 24, 0, 24, 24, 24)
    gradient.addColorStop(0, '#ffffff')
    gradient.addColorStop(0.28, color)
    gradient.addColorStop(1, `${color}00`)
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 48, 48)
  }
  return sprite
}

function linePath(line: Line): Path2D {
  const path = new Path2D()
  const [first, ...rest] = line.points
  path.moveTo(first[0], first[1])
  for (const [x, y] of rest) path.lineTo(x, y)
  return path
}

/** Roads merged by stroke width, lakes and rivers, like the SVG map did. */
function basemapPaths(): { roads: Map<number, string>; lakes: string; rivers: string } {
  const roads = new Map<number, string>()
  for (const road of mapData.roads) {
    const w = road.class === 'major' ? 3 : road.class === 'primary' ? 2 : 1.2
    roads.set(w, (roads.get(w) ?? '') + road.d)
  }
  const lakes = mapData.water.filter((w) => w.kind === 'lake').map((w) => w.d).join('')
  const rivers = mapData.water.filter((w) => w.kind !== 'lake').map((w) => w.d).join('')
  return { roads, lakes, rivers }
}

function buildBasemap(scene: Scene, w: number, h: number, dpr: number, scale: number, offX: number, offY: number): HTMLCanvasElement {
  const basemap = document.createElement('canvas')
  basemap.width = Math.round(w * dpr)
  basemap.height = Math.round(h * dpr)
  const bctx = basemap.getContext('2d')
  if (bctx === null) return basemap
  bctx.setTransform(scale * dpr, 0, 0, scale * dpr, offX * dpr, offY * dpr)
  const palette = scene.palette
  bctx.lineCap = 'round'
  bctx.lineJoin = 'round'

  // City boundary.
  bctx.strokeStyle = palette.borderStrong
  bctx.lineWidth = 3
  bctx.setLineDash([12, 7])
  bctx.stroke(new Path2D(mapData.city))
  bctx.setLineDash([])

  // Roads, merged by stroke width.
  const { roads, lakes, rivers } = basemapPaths()
  bctx.strokeStyle = palette.borderStrong
  for (const [width, d] of roads) {
    bctx.lineWidth = width
    bctx.stroke(new Path2D(d))
  }

  // Water.
  bctx.globalAlpha = 0.8
  bctx.fillStyle = palette.water
  bctx.fill(new Path2D(lakes))
  bctx.globalAlpha = 0.9
  bctx.strokeStyle = palette.water
  bctx.lineWidth = 3
  bctx.stroke(new Path2D(rivers))
  bctx.globalAlpha = 1

  // Metro lines with a surface-coloured casing so they read on any background.
  // On a phone the map is small, so the strokes keep a minimum on-screen width.
  const stroke = Math.max(7, 3.2 / scale)
  for (const line of getLines()) {
    const path = linePath(line)
    bctx.strokeStyle = palette.surface
    bctx.lineWidth = stroke + 4
    bctx.stroke(path)
    bctx.strokeStyle = line.color
    bctx.lineWidth = stroke
    bctx.stroke(path)
  }
  return basemap
}

// ---------------------------------------------------------------------------
// The scene: dots, loads, pulses, labels
// ---------------------------------------------------------------------------

function spriteFor(sprites: Map<string, HTMLCanvasElement>, color: string): void {
  if (!sprites.has(color)) sprites.set(color, makeSprite(color))
}

function buildScene(flow: ApiFlow, palette: Palette): Scene {
  const loads = new Map<string, number>()
  for (const t of flow.trains) loads.set(t.trainId, Math.min(1, t.sold / Math.max(1, t.places)))

  const activity = new Map<string, number>()
  for (const s of flow.stations) activity.set(s.id, s.entries + s.exits)
  const maxActivity = Math.max(1, ...activity.values())

  const stations = getStations()
  const dots: Dot[] = []
  const maxCount = Math.max(1, ...flow.pairs.map((p) => p.count))
  const sprites = new Map<string, HTMLCanvasElement>()

  // One group of glowing dots per journey pair, sized by how many travellers it
  // carries and coloured by the direction of travel.
  for (const pair of flow.pairs) {
    const route = buildRoute(pair.from, pair.to)
    if (route === null) continue
    const direction = routeLegs(pair.from, pair.to)?.[0]?.direction
    const color = direction === 'down' ? DIR_DOWN_COLOR : DIR_UP_COLOR
    spriteFor(sprites, color)
    const n = Math.max(3, Math.min(MAX_PAIR_DOTS, Math.round((pair.count / maxCount) * MAX_PAIR_DOTS)))
    for (let i = 0; i < n; i++) {
      dots.push({
        route,
        dist: Math.random() * route.total,
        speed: route.total / (14 + Math.random() * 20),
        size: 3.5 + Math.random() * 3.5,
        color,
        wait: Math.random() * 6,
        loop: false,
      })
    }
  }

  // Ambient traffic keeps both lines alive even in quiet hours: one colour per direction.
  for (const line of getLines()) {
    const forward = makeRoute(line.points.map(([x, y]) => ({ x, y })))
    const backward = forward === null ? null : makeRoute([...forward.pts].reverse())
    if (forward === null || backward === null) continue
    spriteFor(sprites, DIR_UP_COLOR)
    spriteFor(sprites, DIR_DOWN_COLOR)
    const streams: Array<[Route, string]> = [
      [forward, DIR_UP_COLOR],
      [backward, DIR_DOWN_COLOR],
    ]
    for (let i = 0; i < AMBIENT_DOTS; i++) {
      for (const [route, color] of streams) {
        dots.push({
          route,
          dist: Math.random() * route.total,
          speed: route.total / (26 + Math.random() * 30),
          size: 3 + Math.random() * 3,
          color,
          wait: 0,
          loop: true,
        })
      }
    }
  }

  // Names on the interchanges and the busiest stations, skipping neighbours.
  const candidates = [
    ...stations.filter((s) => s.interchange),
    ...[...stations].sort((a, b) => (activity.get(b.id) ?? 0) - (activity.get(a.id) ?? 0)).slice(0, 6),
  ]
  const labels: Station[] = []
  for (const s of candidates) {
    if (labels.some((t) => Math.hypot(t.x - s.x, t.y - s.y) < 100)) continue
    labels.push(s)
  }

  return { dots, loads, activity, maxActivity, labels, sprites, palette }
}

function advanceDots(dots: Dot[], dt: number): void {
  for (const d of dots) {
    if (d.wait > 0) {
      d.wait -= dt
      continue
    }
    d.dist += d.speed * dt
    if (d.dist >= d.route.total) {
      if (d.loop) d.dist -= d.route.total
      else {
        d.dist = 0
        d.wait = Math.random() * 3
      }
    }
  }
}

/** Under reduced motion every dot sits at a fixed, deterministic place. */
function placeDotsStatic(dots: Dot[]): void {
  dots.forEach((d, i) => {
    d.wait = 0
    d.dist = hash01(`${i}:${d.color}:${d.size.toFixed(2)}`) * d.route.total
  })
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

interface DrawContext {
  ctx: CanvasRenderingContext2D
  basemap: HTMLCanvasElement
  scale: number
  offX: number
  offY: number
  dpr: number
}

function drawFrame(dc: DrawContext, scene: Scene, simMinute: number, tSec: number): void {
  const { ctx, scale, offX, offY, dpr } = dc
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, dc.basemap.width, dc.basemap.height)
  ctx.drawImage(dc.basemap, 0, 0)
  ctx.setTransform(scale * dpr, 0, 0, scale * dpr, offX * dpr, offY * dpr)

  // Markers keep a minimum on-screen size: on a phone the map is small and
  // dots, trains and stations would otherwise shrink out of sight.
  const mark = Math.max(1, 2.2 / (4.5 * scale))

  // Glowing passenger dots, one sprite draw each.
  for (const d of scene.dots) {
    if (d.wait > 0) continue
    const pos = positionAt(d.route, d.dist)
    const sprite = scene.sprites.get(d.color)
    if (sprite === undefined) continue
    const ds = Math.max(d.size, 4 / scale)
    ctx.drawImage(sprite, pos.x - ds / 2, pos.y - ds / 2, ds, ds)
  }

  // Trains, coloured by how full they run: dim when empty, bright when full.
  const simDate = instantAtIndiaMinute(new Date(), simMinute)
  for (const train of trainsAt(simDate)) {
    const load = scene.loads.get(train.id) ?? 0
    const color = getLine(train.line)?.color ?? scene.palette.accent
    ctx.globalAlpha = 0.14 + 0.5 * load
    ctx.strokeStyle = color
    ctx.lineWidth = 2.4 * mark
    ctx.beginPath()
    ctx.arc(train.x, train.y, (7 + 3 * load) * mark, 0, TAU)
    ctx.stroke()
    ctx.globalAlpha = 0.3 + 0.7 * load
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(train.x, train.y, 4.5 * mark, 0, TAU)
    ctx.fill()
    if (load > 0.55) {
      ctx.globalAlpha = 0.5 + 0.5 * load
      ctx.fillStyle = '#ffffff'
      ctx.beginPath()
      ctx.arc(train.x, train.y, 1.6 * mark, 0, TAU)
      ctx.fill()
    }
  }
  ctx.globalAlpha = 1

  // Station circles pulse with their entries plus exits.
  for (const station of getStations()) {
    const act = scene.activity.get(station.id) ?? 0
    const norm = Math.min(1, act / scene.maxActivity)
    const r = (3.5 + 4.5 * norm) * mark
    const period = 3.4 - 2.4 * norm
    const phase = ((tSec / period + hash01(station.id)) % 1 + 1) % 1
    ctx.globalAlpha = (1 - phase) * (0.2 + 0.45 * norm)
    ctx.strokeStyle = scene.palette.accent
    ctx.lineWidth = 1.6 * mark
    ctx.beginPath()
    ctx.arc(station.x, station.y, r + phase * (5 + 9 * norm) * mark, 0, TAU)
    ctx.stroke()
    ctx.globalAlpha = 0.9
    ctx.fillStyle = scene.palette.accent
    ctx.beginPath()
    ctx.arc(station.x, station.y, r, 0, TAU)
    ctx.fill()
    ctx.globalAlpha = 0.8
    ctx.strokeStyle = scene.palette.inkFaint
    ctx.lineWidth = 1.4 * mark
    ctx.stroke()
  }
  ctx.globalAlpha = 1

  // Station names last, with a halo so they stay readable over the dots.
  // On a phone the map is small, so names keep a minimum on-screen size.
  const fontPx = Math.max(22, 11 / scale)
  ctx.font = `600 ${fontPx}px ui-sans-serif, system-ui, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.lineJoin = 'round'
  ctx.lineWidth = fontPx * 0.18
  ctx.strokeStyle = scene.palette.surface
  ctx.fillStyle = scene.palette.ink
  for (const s of scene.labels) {
    ctx.strokeText(s.name, s.x, s.y - fontPx * 0.55)
    ctx.fillText(s.name, s.x, s.y - fontPx * 0.55)
  }
}

// ---------------------------------------------------------------------------
// The component
// ---------------------------------------------------------------------------

export function FlowCanvas({ flow, paused, playing, minute, onHourChange }: FlowCanvasProps) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const clockRef = useRef<HTMLSpanElement>(null)
  const sceneRef = useRef<Scene | null>(null)
  const drawRef = useRef<((tSec: number) => void) | null>(null)
  const pausedRef = useRef(paused)
  const playingRef = useRef(playing)
  const onHourRef = useRef(onHourChange)
  const simMinuteRef = useRef(minute)
  const lastPropRef = useRef(minute)
  const echoRef = useRef(-1)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [paletteVersion, setPaletteVersion] = useState(0)

  pausedRef.current = paused
  playingRef.current = playing
  onHourRef.current = onHourChange

  // The canvas follows the container; jsdom has neither layout nor ResizeObserver.
  useEffect(() => {
    const el = wrapRef.current
    if (el === null) return
    const measure = (): void => {
      const w = el.clientWidth
      const h = el.clientHeight
      setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => measure())
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Rebuild the basemap when the theme flips.
  useEffect(() => {
    if (typeof MutationObserver === 'undefined') return
    const observer = new MutationObserver(() => setPaletteVersion((v) => v + 1))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])

  // A new minute from the slider or the Now button resets the clock, unless it is
  // the echo of an hour the canvas itself just reported.
  useEffect(() => {
    if (minute === lastPropRef.current) return
    lastPropRef.current = minute
    if (minute === echoRef.current * 60) return
    simMinuteRef.current = minute
    drawRef.current?.(0)
  }, [minute])

  const dataKey = useMemo(() => JSON.stringify({ s: flow.stations, p: flow.pairs, t: flow.trains }), [flow])

  // Build the scene and the static basemap; draw one frame when paused or reduced.
  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null || size.w === 0 || size.h === 0) return
    const ctx = canvas.getContext('2d')
    if (ctx === null) return // jsdom and ancient browsers

    const dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.width = Math.round(size.w * dpr)
    canvas.height = Math.round(size.h * dpr)
    const scale = Math.min(size.w / VIEW_W, size.h / VIEW_H)
    const offX = (size.w - VIEW_W * scale) / 2
    const offY = (size.h - VIEW_H * scale) / 2

    const scene = buildScene(flow, readPalette())
    sceneRef.current = scene
    const basemap = buildBasemap(scene, size.w, size.h, dpr, scale, offX, offY)
    const dc: DrawContext = { ctx, basemap, scale, offX, offY, dpr }

    const draw = (tSec: number): void => {
      drawFrame(dc, scene, simMinuteRef.current, tSec)
      const text = formatIndiaTime(instantAtIndiaMinute(new Date(), simMinuteRef.current))
      if (clockRef.current !== null && clockRef.current.textContent !== text) clockRef.current.textContent = text
    }
    drawRef.current = draw

    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (paused || reduce) {
      if (!paused) placeDotsStatic(scene.dots)
      draw(0)
    }
  }, [dataKey, size.w, size.h, paletteVersion])

  // The animation loop, running only while the day is not paused.
  useEffect(() => {
    if (paused) return
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduce) return
    let raf = 0
    let last = performance.now()
    let lastHour = Math.floor(simMinuteRef.current / 60)
    const loop = (now: number): void => {
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      if (playingRef.current) {
        simMinuteRef.current = (simMinuteRef.current + dt * SIM_MIN_PER_SEC) % 1440
        const hour = Math.floor(simMinuteRef.current / 60)
        if (hour !== lastHour) {
          lastHour = hour
          echoRef.current = hour
          onHourRef.current(hour)
        }
      }
      const scene = sceneRef.current
      if (scene !== null) {
        advanceDots(scene.dots, dt)
        drawRef.current?.(now / 1000)
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [paused])

  return (
    // The width cap keeps the map and the hour/play bar below it on the first
    // screen: the drawing is letterboxed inside its box, so a narrower box only
    // centers it, never distorts it.
    <div ref={wrapRef} className="relative mx-auto w-full max-w-4xl" style={{ maxWidth: `calc(56vh * ${VIEW_W} / ${VIEW_H})` }}>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={FLOW_MAP_LABEL}
        className={`mx-auto block h-auto w-full ${paused ? 'flow-paused' : ''}`}
        style={{ aspectRatio: `${VIEW_W} / ${VIEW_H}`, maxHeight: '70vh' }}
      />
      <span
        ref={clockRef}
        aria-hidden="true"
        className="tnum pointer-events-none absolute left-3 top-3 rounded-md border border-border bg-surface px-2 py-1 text-sm font-semibold text-ink"
      >
        {formatIndiaTime(instantAtIndiaMinute(new Date(), minute))}
      </span>
    </div>
  )
}