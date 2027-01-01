import { describe, expect, it } from 'vitest'
import {
  AVERAGE_SPEED_KMH,
  DWELL_SECONDS,
  departuresAt,
  formatDepartureStamp,
  getLineSchedule,
  minutesSinceIndiaMidnight,
  positionAt,
  startOfIndiaDay,
  toIndiaIso,
  trainsAt,
} from './timetable'
import { getLine } from './map-data'
import type { Direction, LineId, Train } from './types'

describe('timetable', () => {
  it('has no trains before the first departure', () => {
    // 05:59 India time, before the first 06:00 departure.
    expect(trainsAt(new Date('2026-06-15T00:29:00Z'))).toEqual([])
  })

  it('has no trains after the last arrival', () => {
    // 23:30 India time; the last 22:00 train arrived long before.
    expect(trainsAt(new Date('2026-06-15T18:00:00Z'))).toEqual([])
  })

  it('has exactly the four origin trains at the first departure', () => {
    // 06:00 India time sharp: both lines, both directions, stopped at their origin.
    const trains = trainsAt(new Date('2026-06-15T00:30:00Z'))
    expect(trains.length).toBe(4)
    for (const train of trains) {
      expect(train.status).toBe('stopped')
      expect(train.km).toBeGreaterThanOrEqual(0)
    }
    expect(new Set(trains.map((t) => t.id)).size).toBe(4)
  })

  it('has trains during the morning peak, all within the line', () => {
    const at = new Date('2026-06-15T03:30:00Z') // 09:00 India time
    const trains = trainsAt(at)
    expect(trains.length).toBeGreaterThan(0)
    for (const train of trains) {
      const line = getLine(train.line)
      expect(line).toBeDefined()
      const lastKm = Math.max(...(line?.stations.map((s) => s.km) ?? [0]))
      expect(train.km).toBeGreaterThanOrEqual(0)
      expect(train.km).toBeLessThanOrEqual(lastKm)
      expect(['moving', 'stopped']).toContain(train.status)
    }
  })

  it('is deterministic for the same time', () => {
    const at = new Date('2026-06-15T03:30:00Z')
    expect(trainsAt(at)).toEqual(trainsAt(at))
  })

  it('clamps positionAt to the track ends', () => {
    const orange = getLine('orange')
    expect(orange).toBeDefined()
    const first = orange?.points[0]
    const last = orange?.points[orange.points.length - 1]
    expect(positionAt('orange', -5)).toEqual({ x: first?.[0], y: first?.[1] })
    expect(positionAt('orange', 9999)).toEqual({ x: last?.[0], y: last?.[1] })
    expect(positionAt('orange', 0)).toEqual({ x: first?.[0], y: first?.[1] })
  })

  it('lists sorted departures at a station', () => {
    const at = new Date('2026-06-15T03:30:00Z') // 09:00 India time
    const departures = departuresAt('sitabuldi', at, 4)
    expect(departures.length).toBe(4)
    const times = departures.map((d) => d.time)
    expect([...times].sort()).toEqual(times)
    for (const departure of departures) {
      expect(departure.towards.length).toBeGreaterThan(0)
      expect(['orange', 'aqua']).toContain(departure.line)
    }
  })

  it('has no departures after service or for unknown stations', () => {
    expect(departuresAt('sitabuldi', new Date('2026-06-15T18:00:00Z'), 5)).toEqual([])
    expect(departuresAt('no-such-station', new Date('2026-06-15T03:30:00Z'), 5)).toEqual([])
    expect(departuresAt('sitabuldi', new Date('2026-06-15T03:30:00Z'), 0)).toEqual([])
  })

  it('converts India time correctly', () => {
    const at = new Date('2026-06-15T03:30:00Z')
    expect(toIndiaIso(at)).toBe('2026-06-15T09:00:00+05:30')
    expect(minutesSinceIndiaMidnight(at)).toBe(540)
    expect(startOfIndiaDay(at).toISOString()).toBe('2026-06-14T18:30:00.000Z')
  })
})

describe('timetable: trips, stops and positions', () => {
  const dayStartMs = startOfIndiaDay(new Date('2026-06-15T03:30:00Z')).getTime()

  /** Fastest a train may move, in km per second: smoothstep peaks at 1.5x the drive speed. */
  function maxSpeedKmPerSec(lineId: LineId): number {
    const line = getLine(lineId)
    if (!line) throw new Error(`unknown line: ${lineId}`)
    const n = line.stations.length
    const tripSeconds = (line.lengthKm / AVERAGE_SPEED_KMH) * 3600
    const driveKmh = (line.lengthKm * 3600) / (tripSeconds - (n - 2) * DWELL_SECONDS)
    return (1.5 * driveKmh) / 3600
  }

  /** Distance from a point to the track polyline of a line, in map units. */
  function distanceToTrack(lineId: LineId, x: number, y: number): number {
    const line = getLine(lineId)
    if (!line) throw new Error(`unknown line: ${lineId}`)
    let best = Number.POSITIVE_INFINITY
    for (let i = 0; i < line.points.length - 1; i++) {
      const [x0, y0] = line.points[i]
      const [x1, y1] = line.points[i + 1]
      const dx = x1 - x0
      const dy = y1 - y0
      const lenSq = dx * dx + dy * dy
      const u = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / lenSq))
      const dist = Math.hypot(x - (x0 + u * dx), y - (y0 + u * dy))
      if (dist < best) best = dist
    }
    return best
  }

  /** Sample one full trip of a line and direction at a fixed step, in milliseconds from the departure. */
  function sampleTrip(lineId: LineId, direction: Direction, depMinute: number, stepMs: number): { t: number; train: Train }[] {
    const sched = getLineSchedule(lineId)
    const depMs = dayStartMs + depMinute * 60_000
    const id = `${lineId}-${direction}-${formatDepartureStamp(new Date(depMs))}`
    // The last sample lands right at the arrival instant, where the train is still on the list.
    const tripMs = Math.floor(sched.tripSeconds * 1000)
    const samples: { t: number; train: Train }[] = []
    const collect = (t: number): void => {
      const found = trainsAt(new Date(depMs + t)).filter((train) => train.id === id)
      expect(found.length).toBe(1)
      samples.push({ t, train: found[0] })
    }
    for (let t = 0; t < tripMs; t += stepMs) collect(t)
    collect(tripMs) // the final arrival, where the train is stopped at the end
    return samples
  }

  it('keeps the same id for the whole trip', () => {
    const samples = sampleTrip('orange', 'up', 540, 2000)
    expect(samples.length).toBeGreaterThan(1000)
    const ids = new Set(samples.map((s) => s.train.id))
    expect(ids.size).toBe(1)
    expect([...ids][0]).toBe('orange-up-20260615-0900')
  })

  it('moves without jumps', () => {
    for (const lineId of ['orange', 'aqua'] as const) {
      for (const direction of ['up', 'down'] as const) {
        const samples = sampleTrip(lineId, direction, 540, 2000)
        const line = getLine(lineId)
        if (!line) throw new Error(`unknown line: ${lineId}`)
        // Between two samples 2 s apart, a train may cover at most the maximum speed times 2 s, plus rounding.
        const boundKm = maxSpeedKmPerSec(lineId) * 2 + 0.002
        // 50 map units equal 1 km; chord is at most the arc.
        const boundUnits = boundKm * 50 + 0.02
        let prev = samples[0].train
        for (let i = 1; i < samples.length; i++) {
          const cur = samples[i].train
          const deltaKm = cur.km - prev.km
          expect(Math.abs(deltaKm)).toBeLessThanOrEqual(boundKm)
          if (direction === 'up') expect(deltaKm).toBeGreaterThanOrEqual(0)
          else expect(deltaKm).toBeLessThanOrEqual(0)
          expect(Math.hypot(cur.x - prev.x, cur.y - prev.y)).toBeLessThanOrEqual(boundUnits)
          expect(cur.km).toBeGreaterThanOrEqual(0)
          expect(cur.km).toBeLessThanOrEqual(line.lengthKm + 0.001)
          prev = cur
        }
      }
    }
  })

  it('stops at every station between the ends', () => {
    for (const lineId of ['orange', 'aqua'] as const) {
      const sched = getLineSchedule(lineId)
      const samples = sampleTrip(lineId, 'up', 540, 2000)
      expect(samples[0].train.status).toBe('stopped')
      const stoppedAt = new Set<string>()
      for (const { train } of samples) {
        if (train.status === 'stopped' && train.stationId) {
          const idx = sched.stationIds.indexOf(train.stationId)
          expect(idx).toBeGreaterThanOrEqual(0)
          expect(Math.abs(train.km - sched.stationKms[idx])).toBeLessThanOrEqual(0.002)
          stoppedAt.add(train.stationId)
          if (idx < sched.stationIds.length - 1) {
            expect(train.nextStationId).toBe(sched.stationIds[idx + 1])
            expect(train.nextArrival).not.toBeNull()
          }
        }
      }
      for (const stationId of sched.stationIds.slice(1, -1)) {
        expect(stoppedAt.has(stationId)).toBe(true)
      }
      // The final sample is the last instant before the arrival: at the end station's km,
      // heading for it as the next station.
      const lastIdx = sched.stationIds.length - 1
      const last = samples[samples.length - 1].train
      expect(Math.abs(last.km - sched.stationKms[lastIdx])).toBeLessThanOrEqual(0.001)
      expect(last.nextStationId).toBe(sched.stationIds[lastIdx])
    }
  })

  it('keeps every position on the track', () => {
    for (const lineId of ['orange', 'aqua'] as const) {
      const samples = sampleTrip(lineId, 'up', 540, 5000)
      for (const { train } of samples) {
        expect(distanceToTrack(lineId, train.x, train.y)).toBeLessThanOrEqual(0.02)
      }
    }
  })

  it('averages about 33 km/h for the whole trip', () => {
    for (const lineId of ['orange', 'aqua'] as const) {
      const samples = sampleTrip(lineId, 'up', 540, 10_000)
      const first = samples[0]
      const last = samples[samples.length - 1]
      const spanHours = (last.t - first.t) / 3_600_000
      const average = (last.train.km - first.train.km) / spanHours
      expect(Math.abs(average - AVERAGE_SPEED_KMH)).toBeLessThanOrEqual(0.5)
    }
  })

  it('has 16 trains at the morning peak, four per line and direction', () => {
    // At 09:00 sharp the trains that left between 08:30 and 09:00 are still running,
    // which is four departures per line and direction: 2 lines x 2 directions x 4.
    const trains = trainsAt(new Date('2026-06-15T03:30:00Z'))
    expect(trains.length).toBe(16)
    expect(new Set(trains.map((t) => t.id)).size).toBe(16)
  })

  it('has no trains at night', () => {
    for (const iso of [
      '2026-06-15T22:45:00+05:30',
      '2026-06-15T23:30:00+05:30',
      '2026-06-15T00:30:00+05:30',
      '2026-06-15T03:00:00+05:30',
      '2026-06-15T05:00:00+05:30',
    ]) {
      expect(trainsAt(new Date(iso))).toEqual([])
    }
  })

  it('still has the last trains shortly after 22:00', () => {
    // 22:30 India time: the four 22:00 departures are still running.
    expect(trainsAt(new Date('2026-06-15T22:30:00+05:30')).length).toBe(4)
  })

  it('maps every track point to itself', () => {
    for (const lineId of ['orange', 'aqua'] as const) {
      const line = getLine(lineId)
      if (!line) throw new Error(`unknown line: ${lineId}`)
      for (const point of line.points) {
        expect(positionAt(lineId, point[2])).toEqual({ x: point[0], y: point[1] })
      }
    }
  })

  it('throws for unknown lines', () => {
    expect(() => positionAt('purple' as LineId, 1)).toThrow(/unknown line/)
  })

  it('keeps departures on the 10-minute headway', () => {
    const at = new Date('2026-06-15T03:30:00Z') // 09:00 India time
    const departures = departuresAt('sitabuldi', at, 8)
    expect(departures.length).toBe(8)
    const byGroup = new Map<string, number[]>()
    for (const departure of departures) {
      const key = `${departure.line}|${departure.towards}`
      const times = byGroup.get(key) ?? []
      times.push(Date.parse(departure.time))
      byGroup.set(key, times)
    }
    for (const times of byGroup.values()) {
      for (let i = 1; i < times.length; i++) {
        const gapSec = (times[i] - times[i - 1]) / 1000
        expect(gapSec).toBeGreaterThanOrEqual(599)
        expect(gapSec).toBeLessThanOrEqual(601)
      }
    }
  })

  it('lists one direction at the ends of a line', () => {
    const at = new Date('2026-06-15T03:30:00Z')
    const orange = getLine('orange')
    if (!orange) throw new Error('orange line missing')
    const firstStation = orange.stations[0]
    const lastStation = orange.stations[orange.stations.length - 1]
    const fromFirst = departuresAt(firstStation.id, at, 5)
    expect(fromFirst.length).toBe(5)
    for (const departure of fromFirst) {
      expect(departure.line).toBe('orange')
      expect(departure.towards).toBe(lastStation.name)
    }
    const fromLast = departuresAt(lastStation.id, at, 5)
    expect(fromLast.length).toBe(5)
    for (const departure of fromLast) {
      expect(departure.line).toBe('orange')
      expect(departure.towards).toBe(firstStation.name)
    }
  })
})