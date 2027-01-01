import type { ApiReadingPoint } from './api'
import { fmtNumber } from './format'
import { formatDateTimeLabel } from './time'

export interface ChartSummaryInput {
  /** Human-readable name of the series, e.g. "Passengers at Sitabuldi". */
  label: string
  /** Description of the window, e.g. "last 24 hours" or "last 7 days". */
  rangeLabel: string
  /** Unit shown after each number, e.g. "passengers" or "µg/m³". */
  unit?: string
  /** 'time' (default) names points by time of day, 'date' by day, 'datetime' by day and time. */
  timeFormat?: 'time' | 'date' | 'datetime'
}

const round1 = (v: number): number => Math.round(v * 10) / 10

/**
 * Percent change from the first to the last point of a series, for the "vs the
 * start of the range" chip on chart cards. Null when there are fewer than two
 * points or the first point is not positive, so no chip is shown.
 */
export function trendDelta(points: ApiReadingPoint[]): number | null {
  if (points.length < 2) return null
  const first = points[0].v
  const last = points[points.length - 1].v
  if (first <= 0) return null
  return Math.round(((last - first) / first) * 100)
}

/**
 * A text summary of chart points for screen readers: how many readings, the
 * average, the lowest and highest values with their moments, and the latest value.
 */
export function chartSummaryText(points: ApiReadingPoint[], input: ChartSummaryInput): string {
  const { label, rangeLabel, unit, timeFormat = 'time' } = input
  const at = formatDateTimeLabel(timeFormat)
  const suffix = unit !== undefined ? ` ${unit}` : ''
  if (points.length === 0) return `${label}, ${rangeLabel}: no readings.`
  let sum = 0
  let min = points[0]
  let max = points[0]
  for (const p of points) {
    sum += p.v
    if (p.v < min.v) min = p
    if (p.v > max.v) max = p
  }
  const latest = points[points.length - 1]
  return (
    `${label}, ${rangeLabel}: ${points.length} readings, ` +
    `average ${fmtNumber(round1(sum / points.length))}${suffix}, ` +
    `lowest ${fmtNumber(round1(min.v))}${suffix} at ${at(min.t)}, ` +
    `highest ${fmtNumber(round1(max.v))}${suffix} at ${at(max.t)}, ` +
    `latest ${fmtNumber(round1(latest.v))}${suffix} at ${at(latest.t)}.`
  )
}