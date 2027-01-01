import { useMemo, useState } from 'react'
import { departuresAt, getStations } from '@twin/shared'
import { LineDot } from './ui/LineBadge'
import { formatIndiaTime } from '../lib/time'

/** Public departure board for the landing page: the next five departures from any
 *  station, straight from the shared timetable — no sign-in needed. The countdown
 *  re-renders with the minute tick of the page, so it never claims a minute it
 *  cannot know. */
export function DepartureBoard({ now, className }: { now: Date; className?: string }) {
  const [stationId, setStationId] = useState('sitabuldi')
  const departures = departuresAt(stationId, now, 5)
  // The station list is static; parsed once per mount, never at module init.
  const stations = useMemo(() => getStations().slice().sort((a, b) => a.name.localeCompare(b.name)), [])

  return (
    <div className={`flex flex-col rounded-xl border border-border bg-surface p-4 ${className ?? ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink">Next departures</h3>
        <label className="flex items-center gap-2 text-xs text-ink-soft">
          <span className="sr-only">Station</span>
          <select
            aria-label="Station"
            value={stationId}
            onChange={(e) => setStationId(e.target.value)}
            className="min-h-10 rounded-lg border border-border bg-surface px-2 py-1 text-xs text-ink"
          >
            {stations.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {departures.length === 0 ? (
        <p className="py-4 text-sm text-ink-soft">
          Service is closed — the first train leaves at 06:00 and the last at 22:00 IST.
        </p>
      ) : (
        <ul className="mt-3 flex flex-col gap-2">
          {departures.map((d, i) => {
            const mins = Math.max(0, Math.ceil((Date.parse(d.time) - now.getTime()) / 60_000))
            return (
              <li
                key={`${d.line}-${d.towards}-${i}`}
                className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 ${
                  i === 0 ? 'border-accent/60 bg-accent-soft' : 'border-border bg-bg'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2 text-sm text-ink" title={`Towards ${d.towards}`}>
                  <LineDot line={d.line} />
                  <span className="truncate">Towards {d.towards}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="tnum rounded-full border border-border bg-surface px-2 py-0.5 text-xs text-ink-soft">
                    {mins === 0 ? 'Due now' : `in ${mins} min`}
                  </span>
                  <span className="tnum text-sm font-medium text-ink">{formatIndiaTime(d.time)}</span>
                </span>
              </li>
            )
          })}
        </ul>
      )}
      <p className="mt-auto pt-3 text-xs text-ink-faint">Every 10 minutes, 06:00–22:00 IST · simulated timetable.</p>
    </div>
  )
}