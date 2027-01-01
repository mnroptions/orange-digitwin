import { getLine, getLineStations, getStationLineEntries, trainsAt } from '@twin/shared'
import { LineDot } from './ui/LineBadge'

/**
 * Where a station sits on each of its lines: a compact line diagram with every
 * station as a tick, the station itself as a highlighted ring, and the trains
 * currently running on that line as markers. The strip is static (no motion),
 * so it stays calm next to the live charts.
 */

const W = 1000
const PAD = 36

/** x on the strip for a position along a line, in kilometres. */
function xAt(km: number, lengthKm: number): number {
  return PAD + Math.min(1, Math.max(0, km / lengthKm)) * (W - 2 * PAD)
}

export function StationPosition({ stationId, now }: { stationId: string; now: Date }) {
  const entries = getStationLineEntries(stationId)
  return (
    <div className="flex flex-col gap-4">
      {entries.map((entry) => {
        const line = getLine(entry.line)
        if (line === undefined) return null
        const stations = getLineStations(entry.line)
        const idx = stations.findIndex((s) => s.id === stationId)
        const first = stations[0]?.name ?? ''
        const last = stations[stations.length - 1]?.name ?? ''
        const before = idx > 0 ? stations[idx - 1].name : null
        const after = idx >= 0 && idx < stations.length - 1 ? stations[idx + 1].name : null
        const trains = trainsAt(now).filter((t) => t.line === entry.line)
        const x = xAt(entry.km, line.lengthKm)
        return (
          <div key={entry.line}>
            <p className="mb-1 flex flex-wrap items-center gap-x-2 text-xs text-ink-soft">
              <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                <LineDot line={entry.line} />
                {line.name}
              </span>
              <span className="tnum">{entry.km.toFixed(1)} km from {first}</span>
              <span className="text-ink-faint">
                {before !== null && after !== null ? `between ${before} and ${after}` : ''}
              </span>
            </p>
            <svg viewBox={`0 0 ${W} 64`} className="h-14 w-full" role="img"
              aria-label={`${entry.km.toFixed(1)} km along the ${line.name}, ${trains.length} trains running`}>
              <line x1={PAD} y1={32} x2={W - PAD} y2={32} stroke={line.color} strokeWidth={3} strokeLinecap="round" opacity={0.4} />
              {stations.map((s) => (
                <circle key={s.id} cx={xAt(s.km, line.lengthKm)} cy={32} r={3.5}
                  fill="var(--c-surface)" stroke={line.color} strokeWidth={1.5} />
              ))}
              {trains.map((t) => (
                <circle key={t.id} cx={xAt(t.km, line.lengthKm)} cy={32} r={5.5} fill={line.color}>
                  <title>{`Train ${t.id} · ${t.status === 'stopped' ? 'at a stop' : 'moving'}`}</title>
                </circle>
              ))}
              <circle cx={x} cy={32} r={8.5} fill="var(--c-surface)" stroke={line.color} strokeWidth={2.5} />
              <circle cx={x} cy={32} r={3.5} fill={line.color} />
            </svg>
            {/* The end labels live in HTML, not inside the scaled SVG: text in a
                1000-unit viewBox shrinks to a few pixels on phone widths, but a
                caption row stays readable at every size. */}
            <div className="flex items-center justify-between gap-2 text-xs text-ink-faint">
              <span className="truncate">{first}</span>
              <span className="tnum shrink-0">{entry.km.toFixed(1)} km</span>
              <span className="truncate text-right">{last}</span>
            </div>
          </div>
        )
      })}
    </div>
  )
}