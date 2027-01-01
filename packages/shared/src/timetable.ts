import type { Departure, Direction, LineId, Train } from './types'
import { getLine, getStationLineEntries } from './map-data'

/** India has a single timezone, UTC+05:30 all year. */
export const IST_OFFSET_MIN = 330

/** First train leaves each end at 06:00 India time. */
export const SERVICE_START_MIN = 360
/** Last train leaves each end at 22:00 India time. */
export const SERVICE_END_MIN = 1320
/** Trains leave every 10 minutes. */
export const HEADWAY_MIN = 10
/** Seconds a train stops at every station between the ends. */
export const DWELL_SECONDS = 25
/** Average speed of the whole trip, in km/h. */
export const AVERAGE_SPEED_KMH = 33

/** Every departure minute of a day, India time: 360, 370, ..., 1320. */
export const SERVICE_DEPARTURE_MINUTES: number[] = (() => {
  const minutes: number[] = []
  for (let m = SERVICE_START_MIN; m <= SERVICE_END_MIN; m += HEADWAY_MIN) minutes.push(m)
  return minutes
})()

/** The Date of midnight (00:00) of the India day `at` lies in. */
export function startOfIndiaDay(at: Date): Date {
  const istMinutes = at.getTime() / 60_000 + IST_OFFSET_MIN
  const dayIndex = Math.floor(istMinutes / 1440)
  return new Date((dayIndex * 1440 - IST_OFFSET_MIN) * 60_000)
}

/** Minutes since India midnight, as a float (0 to 1440). */
export function minutesSinceIndiaMidnight(at: Date): number {
  const istMinutes = at.getTime() / 60_000 + IST_OFFSET_MIN
  return ((istMinutes % 1440) + 1440) % 1440
}

/** ISO string with the India offset, e.g. `2026-12-31T09:00:00+05:30`. */
export function toIndiaIso(date: Date): string {
  const ist = new Date(date.getTime() + IST_OFFSET_MIN * 60_000)
  return `${ist.toISOString().slice(0, 19)}+05:30`
}

/** Stamp of a departure in India time: `YYYYMMDD-HHMM`. */
export function formatDepartureStamp(date: Date): string {
  const ist = new Date(date.getTime() + IST_OFFSET_MIN * 60_000)
  const y = String(ist.getUTCFullYear())
  const mo = String(ist.getUTCMonth() + 1).padStart(2, '0')
  const d = String(ist.getUTCDate()).padStart(2, '0')
  const hh = String(ist.getUTCHours()).padStart(2, '0')
  const mm = String(ist.getUTCMinutes()).padStart(2, '0')
  return `${y}${mo}${d}-${hh}${mm}`
}

interface StationTiming {
  arrival: number
  departure: number
}

export interface LineSchedule {
  lineId: LineId
  lineName: string
  color: string
  lengthKm: number
  stationIds: string[]
  stationNames: string[]
  stationKms: number[]
  /** Timing of the up direction (rising km), seconds from the 06:00-style day start. */
  up: StationTiming[]
  /** Timing of the down direction (falling km). */
  down: StationTiming[]
  /** Seconds of one full trip, end to end. */
  tripSeconds: number
}

const scheduleCache = new Map<LineId, LineSchedule>()

/** Build (once) the timetable of a line: arrival and departure seconds per station, per direction. */
export function getLineSchedule(lineId: LineId): LineSchedule {
  const cached = scheduleCache.get(lineId)
  if (cached) return cached
  const line = getLine(lineId)
  if (!line) throw new Error(`unknown line: ${lineId}`)
  const stations = line.stations
  const n = stations.length
  const tripSeconds = (line.lengthKm / AVERAGE_SPEED_KMH) * 3600
  // Driving time per segment so the whole trip (driving + dwell) averages AVERAGE_SPEED_KMH.
  const driveSpeed = (line.lengthKm * 3600) / (tripSeconds - (n - 2) * DWELL_SECONDS)
  const segments: number[] = []
  for (let i = 0; i < n - 1; i++) {
    segments.push((Math.abs(stations[i + 1].km - stations[i].km) / driveSpeed) * 3600)
  }
  const up: StationTiming[] = new Array(n)
  up[0] = { arrival: 0, departure: 0 }
  for (let i = 1; i < n; i++) {
    const arrival = up[i - 1].departure + segments[i - 1]
    up[i] = { arrival, departure: arrival + (i < n - 1 ? DWELL_SECONDS : 0) }
  }
  const down: StationTiming[] = new Array(n)
  down[n - 1] = { arrival: 0, departure: 0 }
  for (let i = n - 2; i >= 0; i--) {
    const arrival = down[i + 1].departure + segments[i]
    down[i] = { arrival, departure: arrival + (i > 0 ? DWELL_SECONDS : 0) }
  }
  const schedule: LineSchedule = {
    lineId,
    lineName: line.name,
    color: line.color,
    lengthKm: line.lengthKm,
    stationIds: stations.map((s) => s.id),
    stationNames: stations.map((s) => s.name),
    stationKms: stations.map((s) => s.km),
    up,
    down,
    tripSeconds,
  }
  scheduleCache.set(lineId, schedule)
  return schedule
}

/** Position on the track of a line, for a km measured from the first station. */
export function positionAt(line: LineId, km: number): { x: number; y: number } {
  const lineData = getLine(line)
  if (!lineData) throw new Error(`unknown line: ${line}`)
  const points = lineData.points
  if (points.length === 0) throw new Error(`line ${line} has no points`)
  const first = points[0]
  const last = points[points.length - 1]
  if (km <= first[2]) return { x: first[0], y: first[1] }
  if (km >= last[2]) return { x: last[0], y: last[1] }
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, y0, k0] = points[i]
    const [x1, y1, k1] = points[i + 1]
    if (km >= k0 && km <= k1) {
      const u = k1 > k0 ? (km - k0) / (k1 - k0) : 0
      return { x: x0 + (x1 - x0) * u, y: y0 + (y1 - y0) * u }
    }
  }
  return { x: last[0], y: last[1] }
}

interface TrainState {
  km: number
  status: 'moving' | 'stopped'
  stationIndex: number | null
  nextStationIndex: number | null
  nextArrivalSec: number | null
}

/** Smooth accel / brake: zero speed at both ends of a segment. */
function smooth(u: number): number {
  return u * u * (3 - 2 * u)
}

function trainStateAt(sched: LineSchedule, direction: Direction, t: number): TrainState {
  const n = sched.stationIds.length
  const timing = direction === 'up' ? sched.up : sched.down
  let dwell: number | null = null
  if (t <= 0) dwell = direction === 'up' ? 0 : n - 1
  else if (t >= sched.tripSeconds) dwell = direction === 'up' ? n - 1 : 0
  else {
    for (let i = 1; i <= n - 2; i++) {
      if (t >= timing[i].arrival && t <= timing[i].departure) {
        dwell = i
        break
      }
    }
  }
  if (dwell !== null) {
    const next = direction === 'up' ? dwell + 1 : dwell - 1
    const hasNext = next >= 0 && next < n
    return {
      km: sched.stationKms[dwell],
      status: 'stopped',
      stationIndex: dwell,
      nextStationIndex: hasNext ? next : null,
      nextArrivalSec: hasNext ? timing[next].arrival : null,
    }
  }
  for (let j = 0; j < n - 1; j++) {
    const start = direction === 'up' ? timing[j].departure : timing[j + 1].departure
    const end = direction === 'up' ? timing[j + 1].arrival : timing[j].arrival
    if (t > start && t < end) {
      const u = (t - start) / (end - start)
      const s = smooth(u)
      const kmA = direction === 'up' ? sched.stationKms[j] : sched.stationKms[j + 1]
      const kmB = direction === 'up' ? sched.stationKms[j + 1] : sched.stationKms[j]
      return {
        km: kmA + (kmB - kmA) * s,
        status: 'moving',
        stationIndex: direction === 'up' ? j : j + 1,
        nextStationIndex: direction === 'up' ? j + 1 : j,
        nextArrivalSec: direction === 'up' ? timing[j + 1].arrival : timing[j].arrival,
      }
    }
  }
  // Not reachable for valid t; fall back to the arrival station.
  return {
    km: sched.stationKms[n - 1],
    status: 'stopped',
    stationIndex: n - 1,
    nextStationIndex: null,
    nextArrivalSec: null,
  }
}

/** All trains that are on the track at `at`, for both lines and both directions. */
export function trainsAt(at: Date): Train[] {
  const atMs = at.getTime()
  // An invalid date makes every window comparison below false, which would emit a
  // phantom train for every departure minute; treat it as "no trains".
  if (!Number.isFinite(atMs)) return []
  const dayStartMs = startOfIndiaDay(at).getTime()
  const trains: Train[] = []
  for (const lineId of ['orange', 'aqua'] as const) {
    const sched = getLineSchedule(lineId)
    for (const m of SERVICE_DEPARTURE_MINUTES) {
      const depMs = dayStartMs + m * 60_000
      const tSec = (atMs - depMs) / 1000
      if (tSec < 0 || tSec > sched.tripSeconds) continue
      for (const direction of ['up', 'down'] as const) {
        const state = trainStateAt(sched, direction, tSec)
        const pos = positionAt(lineId, state.km)
        const train: Train = {
          id: `${lineId}-${direction}-${formatDepartureStamp(new Date(depMs))}`,
          line: lineId,
          direction,
          km: Math.round(state.km * 1000) / 1000,
          x: Math.round(pos.x * 100) / 100,
          y: Math.round(pos.y * 100) / 100,
          status: state.status,
          stationId: state.stationIndex !== null ? sched.stationIds[state.stationIndex] : null,
          nextStationId: state.nextStationIndex !== null ? sched.stationIds[state.nextStationIndex] : null,
          nextArrival: state.nextArrivalSec !== null ? toIndiaIso(new Date(depMs + state.nextArrivalSec * 1000)) : null,
        }
        trains.push(train)
      }
    }
  }
  return trains
}

/** Next departures from a station, soonest first. */
export function departuresAt(stationId: string, at: Date, count: number): Departure[] {
  const entries = getStationLineEntries(stationId)
  if (entries.length === 0 || count <= 0) return []
  const dayStartMs = startOfIndiaDay(at).getTime()
  const atMs = at.getTime()
  const result: Departure[] = []
  for (const entry of entries) {
    const sched = getLineSchedule(entry.line)
    const n = sched.stationIds.length
    const idx = sched.stationIds.indexOf(entry.id)
    for (const direction of ['up', 'down'] as const) {
      if (direction === 'up' && idx >= n - 1) continue
      if (direction === 'down' && idx <= 0) continue
      const timing = direction === 'up' ? sched.up : sched.down
      const offsetSec = timing[idx].departure
      const towards = direction === 'up' ? sched.stationNames[n - 1] : sched.stationNames[0]
      for (const m of SERVICE_DEPARTURE_MINUTES) {
        const depMs = dayStartMs + (m * 60 + offsetSec) * 1000
        if (depMs < atMs) continue
        result.push({ line: entry.line, towards, time: toIndiaIso(new Date(depMs)) })
      }
    }
  }
  result.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0))
  return result.slice(0, count)
}