import { formatIndiaTime } from './time'

/** Display helpers shared across pages. */

/** Human label for a metric id used by alerts and readings. */
export function metricLabel(metric: string): string {
  switch (metric) {
    case 'passengers':
      return 'Passengers'
    case 'power_kw':
      return 'Power'
    case 'pm25':
      return 'PM2.5'
    case 'traffic':
      return 'Traffic'
    default:
      return metric
  }
}

/** Fixed note list accepted by the alert-acknowledge endpoint. */
export const NOTE_VALUES = ['checked', 'cleared', 'team_sent', 'false_alarm'] as const
export type NoteValue = (typeof NOTE_VALUES)[number]

export function noteLabel(note: string): string {
  switch (note) {
    case 'checked':
      return 'Checked'
    case 'cleared':
      return 'Cleared'
    case 'team_sent':
      return 'Team sent'
    case 'false_alarm':
      return 'False alarm'
    default:
      return note
  }
}

/** 12345 -> "12,345". */
export function fmtNumber(n: number): string {
  return n.toLocaleString('en-US')
}

/** "Aqua ↓ 18:00" — a short, human-readable train label. */
export function formatTrainLabel(line: string, trainId: string, departs: string): string {
  const direction = trainId.split('-')[1] === 'up' ? '↑' : '↓'
  return `${line === 'orange' ? 'Orange' : 'Aqua'} ${direction} ${formatIndiaTime(departs)}`
}

/** Minute-of-day (0..1439) -> "HH:MM". */
export function minuteToLabel(minute: number): string {
  const h = Math.floor(minute / 60)
  const m = minute % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/** Whole percent a value is over its limit; 0 when at or under the limit. */
export function overPercent(value: number, limit: number): number {
  if (limit <= 0) return 0
  return Math.max(0, Math.round((value / limit - 1) * 100))
}

/** One named reading used when checking a threshold. */
export interface LimitItem {
  name: string
  value: number | null
}

/** Items strictly above a threshold, highest first — used to show which stations
 *  and sites currently breach each alert threshold. */
export function overLimit(items: LimitItem[], threshold: number): { name: string; value: number }[] {
  return items
    .filter((item): item is { name: string; value: number } => item.value !== null && item.value > threshold)
    .sort((a, b) => b.value - a.value)
}
/** Inline background for a themed range input: the orange progress fill runs from
 *  the left edge to `f` (0 to 1), the rest of the track stays on the inset colour. */
export function trackFill(f: number): string {
  const pct = Math.round(Math.min(1, Math.max(0, f)) * 1000) / 10
  return `linear-gradient(to right, var(--c-accent) 0%, var(--c-accent) ${pct}%, var(--c-surface-2) ${pct}%, var(--c-surface-2) 100%)`
}
