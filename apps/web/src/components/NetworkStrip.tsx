import { useEffect, useState } from 'react'
import { getLine, trainsAt } from '@twin/shared'
import type { ReplayClock } from '../lib/useReplayTime'
import { formatIndiaTime } from '../lib/time'

/**
 * The live network strip at the top of the control room: both lines as
 * horizontal tracks with their stations as ticks — interchange stations stand
 * out as rings — and every train currently on the track as a marker that
 * moves along its line. The strip re-reads the timetable twice a second; the
 * CSS transition on each marker carries it between updates, so motion stays
 * smooth. Under reduced motion the markers step without interpolation.
 */

const W = 1000
const PAD = 40
const ROW_Y: Record<'orange' | 'aqua', number> = { orange: 60, aqua: 118 }

export function NetworkStrip({ clock }: { clock: ReplayClock }) {
  const [now, setNow] = useState(() => clock.now())

  useEffect(() => {
    const id = window.setInterval(() => setNow(clock.now()), 500)
    return () => window.clearInterval(id)
  }, [clock])

  const trains = trainsAt(now)

  return (
    // On phones the strip keeps a readable minimum width and scrolls sideways
    // instead of shrinking to hairlines. The region is focusable so keyboard
    // users can reach the sideways scroll (axe scrollable-region-focusable).
    <div role="region" aria-label="Network strip, both lines" tabIndex={0} className="overflow-x-auto">
    <svg
      viewBox={`0 0 ${W} 140`}
      className="h-auto w-full min-w-[560px]"
      role="img"
      aria-label={`Network strip: ${trains.length} trains on both lines at ${formatIndiaTime(now)} India time`}
    >
      <text x={W - PAD} y={18} textAnchor="end" fill="var(--c-ink-faint)" fontSize={12}>
        {formatIndiaTime(now)} IST
      </text>
      {(['orange', 'aqua'] as const).map((line) => {
        const sched = getLine(line)
        if (!sched) return null
        const y = ROW_Y[line]
        /** x on the strip for a position along the line, in kilometres. */
        const xAt = (km: number) => PAD + Math.min(1, Math.max(0, km / sched.lengthKm)) * (W - 2 * PAD)
        return (
          <g key={line}>
            <text x={PAD} y={y - 20} fill="var(--c-ink-soft)" fontSize={13} fontWeight={600}>
              {sched.name}
              <tspan fill="var(--c-ink-faint)" fontWeight={400}>
                {` · ${sched.lengthKm.toFixed(1)} km · ${sched.stations.length} stations`}
              </tspan>
            </text>
            <line x1={PAD} y1={y} x2={W - PAD} y2={y} stroke={sched.color} strokeWidth={4} strokeLinecap="round" />
            {sched.stations.map((station) => (
              <line
                key={station.id}
                x1={xAt(station.km)}
                y1={y - (station.interchange ? 8 : 5)}
                x2={xAt(station.km)}
                y2={y + (station.interchange ? 8 : 5)}
                stroke={station.interchange ? 'var(--c-ink)' : 'var(--c-border-strong)'}
                strokeWidth={station.interchange ? 3 : 2}
              >
                <title>{station.interchange ? `${station.name} — interchange` : station.name}</title>
              </line>
            ))}
            {trains
              .filter((train) => train.line === line)
              .map((train) => (
                <g key={train.id} className="strip-train" style={{ transform: `translateX(${xAt(train.km)}px)` }}>
                  <rect x={-8} y={y - 15} width={16} height={9} rx={3} fill={sched.color} />
                  <rect x={-5} y={y - 13} width={10} height={3} rx={1.5} fill="var(--c-surface)" opacity={0.9} />
                </g>
              ))}
          </g>
        )
      })}
      {trains.length === 0 && (
        <text x={W / 2} y={90} textAnchor="middle" fill="var(--c-ink-soft)" fontSize={13}>
          No trains on the track — service runs 06:00 to 22:00
        </text>
      )}
    </svg>
    </div>
  )
}