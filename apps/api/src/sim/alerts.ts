import { randomUUID } from 'node:crypto'
import type { LiveNotification, Metric, Settings } from '@twin/shared'
import { DEFAULT_SETTINGS, LIVE_CHANNEL } from '@twin/shared'
import type { Queryable } from '../db/client'

/** A reading that is above its threshold and has no open alert yet. */
export interface AlertCandidate {
  sourceId: string
  metric: Metric
  value: number
  threshold: number
}

/** Identifies a source and metric pair, for the "one open alert per pair" rule. */
export function alertKey(sourceId: string, metric: string): string {
  return `${sourceId}|${metric}`
}

/** The limit of a metric, from the settings row. */
export function thresholdFor(metric: Metric, settings: Settings): number {
  switch (metric) {
    case 'passengers':
      return settings.passengersHigh
    case 'power_kw':
      return settings.powerHigh
    case 'pm25':
      return settings.pm25High
    case 'traffic':
      return settings.trafficHigh
  }
}

/**
 * The readings that need a new alert: value above the threshold, and no alert
 * already open for that source and metric. Pure.
 */
export function planAlerts(
  readings: { sourceId: string; metric: Metric; value: number }[],
  settings: Settings,
  openKeys: ReadonlySet<string>,
): AlertCandidate[] {
  const candidates: AlertCandidate[] = []
  for (const reading of readings) {
    const threshold = thresholdFor(reading.metric, settings)
    if (reading.value > threshold && !openKeys.has(alertKey(reading.sourceId, reading.metric))) {
      candidates.push({ sourceId: reading.sourceId, metric: reading.metric, value: reading.value, threshold })
    }
  }
  return candidates
}

/** The current settings row, with the defaults when the row is missing. */
export async function loadSettings(q: Queryable): Promise<Settings> {
  const res = await q.query<{
    passengers_high: number
    power_high: number
    pm25_high: number
    traffic_high: number
    tickets_per_train: number
  }>('SELECT passengers_high, power_high, pm25_high, traffic_high, tickets_per_train FROM settings WHERE id = true')
  const row = res.rows[0]
  if (!row) return { ...DEFAULT_SETTINGS }
  return {
    passengersHigh: row.passengers_high,
    powerHigh: row.power_high,
    pm25High: row.pm25_high,
    trafficHigh: row.traffic_high,
    ticketsPerTrain: row.tickets_per_train,
  }
}

/** The source and metric pairs that already have an open alert. */
export async function loadOpenAlertKeys(q: Queryable): Promise<Set<string>> {
  const res = await q.query<{ source_id: string; metric: string }>(
    `SELECT source_id, metric FROM alerts WHERE status = 'open'`,
  )
  return new Set(res.rows.map((row) => alertKey(row.source_id, row.metric)))
}

/**
 * Creates the alert when none is open for the source and metric (checked in the
 * same statement, so concurrent runs cannot double-create), then notifies the
 * server on the live channel. Returns the new alert id, or null when one was
 * already open.
 */
export async function createAlert(q: Queryable, candidate: AlertCandidate): Promise<string | null> {
  const id = randomUUID()
  const res = await q.query<{ id: string }>(
    `INSERT INTO alerts (id, source_id, metric, value, threshold, status, created_at)
     SELECT $1, $2, $3, $4, $5, 'open', now()
     WHERE NOT EXISTS (SELECT 1 FROM alerts WHERE source_id = $2 AND metric = $3 AND status = 'open')
     RETURNING id`,
    [id, candidate.sourceId, candidate.metric, candidate.value, candidate.threshold],
  )
  const row = res.rows[0]
  if (!row) return null
  const notification: LiveNotification = {
    type: 'alert',
    alert: {
      id: row.id,
      sourceId: candidate.sourceId,
      metric: candidate.metric,
      value: candidate.value,
      threshold: candidate.threshold,
      createdAt: new Date().toISOString(),
    },
  }
  await q.query('SELECT pg_notify($1, $2)', [LIVE_CHANNEL, JSON.stringify(notification)])
  return row.id
}