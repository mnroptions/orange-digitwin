import { startOfIndiaDay } from '@twin/shared'

const IST_OFFSET_MS = 330 * 60_000 // Asia/Kolkata is UTC+05:30 all year.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function asDate(at: string | number | Date): Date {
  return at instanceof Date ? at : new Date(at)
}

/** Time of day in India: `09:40`. Used for every timestamp in the UI. */
export function formatIndiaTime(at: string | number | Date): string {
  const ist = new Date(asDate(at).getTime() + IST_OFFSET_MS)
  const hh = String(ist.getUTCHours()).padStart(2, '0')
  const mm = String(ist.getUTCMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

/** Day in India: `31 Dec`. Used for multi-day chart axes and summaries. */
export function formatIndiaDate(at: string | number | Date): string {
  const d = asDate(at)
  const ist = new Date(d.getTime() + IST_OFFSET_MS)
  return `${ist.getUTCDate()} ${MONTHS[ist.getUTCMonth()]}`
}

/** Day and time in India: `31 Dec, 09:40`. */
export function formatIndiaDateTime(at: string | number | Date): string {
  const d = asDate(at)
  const ist = new Date(d.getTime() + IST_OFFSET_MS)
  return `${ist.getUTCDate()} ${MONTHS[ist.getUTCMonth()]}, ${formatIndiaTime(d)}`
}

/** The label formatter for chart axes: 'time' → `09:40`, 'date' → `31 Dec`, 'datetime' → `31 Dec, 09:40`. */
export function formatDateTimeLabel(kind: 'time' | 'date' | 'datetime'): (at: string | number | Date) => string {
  if (kind === 'date') return formatIndiaDate
  if (kind === 'datetime') return formatIndiaDateTime
  return formatIndiaTime
}

/** The instant of `minute` (0–1439, India minutes) of the India day `anchor` lies in. */
export function instantAtIndiaMinute(anchor: Date, minute: number): Date {
  return new Date(startOfIndiaDay(anchor).getTime() + minute * 60_000)
}

/** Whole minutes (0–1439) since India midnight, for the map time slider. */
export function indiaMinuteOfDay(at: Date): number {
  const istMinutes = at.getTime() / 60_000 + 330
  return Math.floor(((istMinutes % 1440) + 1440) % 1440)
}

/** How long ago `at` was, in India: `just now`, `4 min ago`, `2 h ago`, `3 days ago`. */
export function formatIndiaRelative(at: string | number | Date): string {
  const mins = Math.floor((Date.now() - asDate(at).getTime()) / 60_000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.floor(hours / 24)
  return days === 1 ? '1 day ago' : `${days} days ago`
}

/** True during the India night, 22:00–06:00 — the hours with no live trains. */
export function isIndiaNight(at: Date): boolean {
  const hour = Math.floor(indiaMinuteOfDay(at) / 60)
  return hour >= 22 || hour < 6
}