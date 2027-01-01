import type { Queryable } from '../db/client'
import type { Metric } from '@twin/shared'
import {
  DEFAULT_SETTINGS,
  getStations,
  getSites,
  metricsForSource,
  readingValue,
  startOfIndiaDay,
} from '@twin/shared'
import { mulberry32, uuidFromRandom } from './prng'
import { insertRows } from './bulk'
import type { SeededUser } from './users'

const DAY_MS = 86_400_000
const HOUR_MS = 3_600_000
const OPEN_COUNT = 3
const ACK_COUNT = 5
const NOTES = ['checked', 'cleared', 'team_sent', 'false_alarm']

interface Candidate {
  sourceId: string
  metric: Metric
  value: number
  threshold: number
  at: Date
}

/**
 * Seeds a few alerts by scanning the last 7 days of simulated readings:
 * every hour of every day, every source and metric whose value exceeds the
 * default threshold is a candidate. The most severe ones become the alerts:
 * the top 3 stay open, the next 5 are acknowledged by the demo operator.
 */
export async function seedAlerts(pool: Queryable, now: Date, operator: SeededUser): Promise<number> {
  const thresholds: Record<Metric, number> = {
    passengers: DEFAULT_SETTINGS.passengersHigh,
    power_kw: DEFAULT_SETTINGS.powerHigh,
    pm25: DEFAULT_SETTINGS.pm25High,
    traffic: DEFAULT_SETTINGS.trafficHigh,
  }
  const sources = [...getStations().map((station) => station.id), ...getSites().map((site) => site.id)]
  const nowMs = now.getTime()

  const candidates: Candidate[] = []
  for (let daysAgo = 0; daysAgo < 7; daysAgo++) {
    const dayStartMs = startOfIndiaDay(new Date(nowMs - daysAgo * DAY_MS)).getTime()
    for (const sourceId of sources) {
      for (const metric of metricsForSource(sourceId)) {
        for (let hour = 0; hour < 24; hour++) {
          const at = new Date(dayStartMs + hour * HOUR_MS)
          // Only keep times that are safely in the past.
          if (at.getTime() > nowMs - HOUR_MS) continue
          const value = readingValue(sourceId, metric, at)
          const threshold = thresholds[metric]
          if (value > threshold) candidates.push({ sourceId, metric, value, threshold, at })
        }
      }
    }
  }

  // Most severe first, then most recent; one entry per source and metric so
  // the open alerts stay unique.
  candidates.sort((a, b) => b.value / b.threshold - a.value / a.threshold || b.at.getTime() - a.at.getTime())
  const picked: Candidate[] = []
  const seen = new Set<string>()
  for (const candidate of candidates) {
    const key = `${candidate.sourceId}|${candidate.metric}`
    if (seen.has(key)) continue
    seen.add(key)
    picked.push(candidate)
    if (picked.length >= OPEN_COUNT + ACK_COUNT) break
  }

  const rand = mulberry32(13579)
  const rows: [string, string, Metric, number, number, string, string | null, Date, Date | null, string | null][] = []
  picked.forEach((candidate, index) => {
    const id = uuidFromRandom(rand)
    if (index < OPEN_COUNT) {
      rows.push([id, candidate.sourceId, candidate.metric, candidate.value, candidate.threshold, 'open', null, candidate.at, null, null])
    } else {
      const note = NOTES[(index - OPEN_COUNT) % NOTES.length]
      const ackOffset = (1 + ((index - OPEN_COUNT) % 3)) * HOUR_MS
      const ackAt = new Date(Math.min(candidate.at.getTime() + ackOffset, nowMs))
      rows.push([id, candidate.sourceId, candidate.metric, candidate.value, candidate.threshold, 'acknowledged', note, candidate.at, ackAt, operator.id])
    }
  })

  await insertRows(pool, 'alerts', ['id', 'source_id', 'metric', 'value', 'threshold', 'status', 'note', 'created_at', 'acknowledged_at', 'acknowledged_by'], rows)
  return rows.length
}