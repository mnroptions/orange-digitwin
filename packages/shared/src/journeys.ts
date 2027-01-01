import type { Direction, JourneyLeg, JourneyPlan, LineId } from './types'
import { getLineStations, getStation, getStationLineEntries } from './map-data'
import {
  SERVICE_DEPARTURE_MINUTES,
  formatDepartureStamp,
  getLineSchedule,
  startOfIndiaDay,
  toIndiaIso,
} from './timetable'

/** Fare in whole rupees by distance along the lines. The tiers are invented for the demo. */
export function fareAmount(km: number): number {
  if (km <= 3) return 10
  if (km <= 6) return 15
  if (km <= 9) return 20
  if (km <= 12) return 25
  if (km <= 18) return 30
  return 35
}

const INTERCHANGE_STATION = 'sitabuldi'
/** Minimum change time at the interchange, in seconds. */
export const MIN_CHANGE_SECONDS = 180

interface RouteLeg {
  line: LineId
  fromIndex: number
  toIndex: number
  direction: Direction
  km: number
}

function stationIndexInLine(line: LineId, stationId: string): number {
  return getLineStations(line).findIndex((s) => s.id === stationId)
}

/**
 * The legs of a journey from one station to another: one leg on a shared line,
 * or two legs with a change at Sitabuldi. Null when either station is unknown
 * or the stations are the same.
 */
export function routeLegs(fromId: string, toId: string): RouteLeg[] | null {
  if (fromId === toId) return null
  const fromEntries = getStationLineEntries(fromId)
  const toEntries = getStationLineEntries(toId)
  if (fromEntries.length === 0 || toEntries.length === 0) return null

  for (const fe of fromEntries) {
    const te = toEntries.find((t) => t.line === fe.line)
    if (te) {
      const fromIdx = stationIndexInLine(fe.line, fromId)
      const toIdx = stationIndexInLine(fe.line, toId)
      const km = Math.abs(te.km - fe.km)
      return [
        {
          line: fe.line,
          fromIndex: fromIdx,
          toIndex: toIdx,
          direction: te.km > fe.km ? 'up' : 'down',
          km,
        },
      ]
    }
  }

  // Two legs through the interchange, when the two lines do not overlap.
  const lineA = fromEntries[0].line
  const lineB = toEntries[0].line
  const fromIdxA = stationIndexInLine(lineA, fromId)
  const sitabuldiIdxA = stationIndexInLine(lineA, INTERCHANGE_STATION)
  const sitabuldiIdxB = stationIndexInLine(lineB, INTERCHANGE_STATION)
  const toIdxB = stationIndexInLine(lineB, toId)
  if (fromIdxA < 0 || sitabuldiIdxA < 0 || sitabuldiIdxB < 0 || toIdxB < 0) return null
  const kmA = Math.abs(getLineStations(lineA)[sitabuldiIdxA].km - getLineStations(lineA)[fromIdxA].km)
  const kmB = Math.abs(getLineStations(lineB)[toIdxB].km - getLineStations(lineB)[sitabuldiIdxB].km)
  return [
    {
      line: lineA,
      fromIndex: fromIdxA,
      toIndex: sitabuldiIdxA,
      direction: getLineStations(lineA)[sitabuldiIdxA].km > getLineStations(lineA)[fromIdxA].km ? 'up' : 'down',
      km: kmA,
    },
    {
      line: lineB,
      fromIndex: sitabuldiIdxB,
      toIndex: toIdxB,
      direction: getLineStations(lineB)[toIdxB].km > getLineStations(lineB)[sitabuldiIdxB].km ? 'up' : 'down',
      km: kmB,
    },
  ]
}

interface LegTimes {
  trainId: string
  line: LineId
  from: string
  to: string
  departs: string
  arrives: string
  departsMs: number
  arrivesMs: number
}

function legTimes(leg: RouteLeg, departureMin: number, dayStartMs: number): LegTimes {
  const sched = getLineSchedule(leg.line)
  const timing = leg.direction === 'up' ? sched.up : sched.down
  const originDepMs = dayStartMs + departureMin * 60_000
  const departsMs = originDepMs + timing[leg.fromIndex].departure * 1000
  const arrivesMs = originDepMs + timing[leg.toIndex].arrival * 1000
  return {
    trainId: `${leg.line}-${leg.direction}-${formatDepartureStamp(new Date(originDepMs))}`,
    line: leg.line,
    from: sched.stationIds[leg.fromIndex],
    to: sched.stationIds[leg.toIndex],
    departs: toIndiaIso(new Date(departsMs)),
    arrives: toIndiaIso(new Date(arrivesMs)),
    departsMs,
    arrivesMs,
  }
}

function makePlan(times: LegTimes[], legKm: number[]): JourneyPlan {
  const legs: JourneyLeg[] = times.map((t, i) => ({
    trainId: t.trainId,
    line: t.line,
    from: t.from,
    to: t.to,
    departs: t.departs,
    arrives: t.arrives,
    km: legKm[i],
  }))
  const totalKm = legKm.reduce((sum, k) => sum + k, 0)
  return { legs, km: totalKm, amount: fareAmount(totalKm) }
}

/**
 * The next journeys from one station to another, soonest first: one leg on a
 * shared line, or two legs with a change at Sitabuldi of at least 3 minutes.
 * When the day's departures are used up (after 22:00 India time) the search
 * rolls over into the following days, so the list is never empty at night.
 */
export function journeysAt(fromId: string, toId: string, at: Date, count: number): JourneyPlan[] {
  if (count <= 0) return []
  const legs = routeLegs(fromId, toId)
  if (!legs) return []
  const firstDayMs = startOfIndiaDay(at).getTime()
  const atMs = at.getTime()
  const legKm = legs.map((leg) => leg.km)
  const out: JourneyPlan[] = []
  // Up to three days ahead: the rest of today, then the following mornings.
  for (let day = 0; day < 3 && out.length < count; day++) {
    const dayStartMs = day === 0 ? firstDayMs : firstDayMs + day * 86_400_000
    // Today only counts departures still ahead of `at`; later days count fully.
    const minMs = day === 0 ? atMs : dayStartMs
    for (const m of SERVICE_DEPARTURE_MINUTES) {
      const leg1 = legTimes(legs[0], m, dayStartMs)
      if (leg1.departsMs < minMs) continue
      if (legs.length === 1) {
        out.push(makePlan([leg1], legKm))
        if (out.length >= count) break
        continue
      }
      let leg2: LegTimes | null = null
      for (const m2 of SERVICE_DEPARTURE_MINUTES) {
        const candidate = legTimes(legs[1], m2, dayStartMs)
        if (candidate.departsMs >= leg1.arrivesMs + MIN_CHANGE_SECONDS * 1000) {
          leg2 = candidate
          break
        }
      }
      if (!leg2) continue
      out.push(makePlan([leg1, leg2], legKm))
      if (out.length >= count) break
    }
  }
  return out
}

/** True when both stations are known and different. */
export function isRouteable(fromId: string, toId: string): boolean {
  if (fromId === toId) return false
  return getStation(fromId) !== undefined && getStation(toId) !== undefined && routeLegs(fromId, toId) !== null
}