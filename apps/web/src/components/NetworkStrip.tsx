import { useEffect, useState } from 'react'
import { getLine, trainsAt, type Train } from '@twin/shared'
import type { ReplayClock } from '../lib/useReplayTime'
import { formatIndiaTime } from '../lib/time'

/**
 * The live network strip at the top of the control room: both lines as
 * horizontal tracks with their stations as ticks — interchange stations stand
 * out as rings — and every train currently on the track as a marker that
 * moves along its line. Hovering, tapping or focusing a train opens a small
 * tooltip with its next station and arrival time. The strip re-reads the
 * timetable twice a second; the CSS transition on each marker carries it
 * between updates, so motion stays smooth. Under reduced motion the markers
 * step without interpolation.
 */

const W = 1000
const PAD = 40
const ROW_Y: Record<'orange' | 'aqua', number> = { orange: 60, aqua: 118 }

/** x on the strip for a position along a line, in kilometres. */
function xAt(km: number, lengthKm: number): number {
  return PAD + Math.min(1, Math.max(0, km / lengthKm)) * (W - 2 * PAD)
}

/** Display name of the station a train refers to, or null when unknown. */
function stationName(line: Train['line'], id: string | null): string | null {
  if (id === null) return null
  return getLine(line)?.stations.find((station) => station.id === id)?.name ?? id
}

/** The tooltip lines for a train: where it goes next, and when it gets there. */
function tooltipLines(train: Train): string[] {
  const next = stationName(train.line, train.nextStationId)
  if (next === null) {
    const at = stationName(train.line, train.stationId)
    return [at === null ? 'Final stop' : `At ${at}`, train.status === 'stopped' ? 'boarding' : 'ending run']
  }
  const lines = [`Next: ${next}`]
  if (train.nextArrival !== null) lines.push(`arriving ${formatIndiaTime(train.nextArrival)}`)
  return lines
}

export function NetworkStrip({ clock }: { clock: ReplayClock }) {
  const [now, setNow] = useState(() => clock.now())
  const [activeId, setActiveId] = useState<string | null>(null)

  useEffect(() => {
    const id = window.setInterval(() => setNow(clock.now()), 500)
    return () => window.clearInterval(id)
  }, [clock])

  const trains = trainsAt(now)
  const active = trains.find((train) => train.id === activeId) ?? null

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
                x1={xAt(station.km, sched.lengthKm)}
                y1={y - (station.interchange ? 8 : 5)}
                x2={xAt(station.km, sched.lengthKm)}
                y2={y + (station.interchange ? 8 : 5)}
                stroke={station.interchange ? 'var(--c-ink)' : 'var(--c-border-strong)'}
                strokeWidth={station.interchange ? 3 : 2}
              >
                <title>{station.interchange ? `${station.name} — interchange` : station.name}</title>
              </line>
            ))}
            {trains
              .filter((train) => train.line === line)
              .map((train) => {
                const aria = tooltipLines(train).join(', ')
                return (
                  <g
                    key={train.id}
                    className="strip-train"
                    style={{ transform: `translateX(${xAt(train.km, sched.lengthKm)}px)`, cursor: 'pointer' }}
                    tabIndex={0}
                    aria-label={aria}
                    onMouseEnter={() => setActiveId(train.id)}
                    onMouseLeave={() => setActiveId((id) => (id === train.id ? null : id))}
                    onFocus={() => setActiveId(train.id)}
                    onBlur={() => setActiveId((id) => (id === train.id ? null : id))}
                    onClick={() => setActiveId(train.id)}
                  >
                    <title>{aria}</title>
                    <rect x={-8} y={y - 15} width={16} height={9} rx={3} fill={sched.color} />
                    <rect x={-5} y={y - 13} width={10} height={3} rx={1.5} fill="var(--c-surface)" opacity={0.9} />
                  </g>
                )
              })}
          </g>
        )
      })}
      {active !== null && (() => {
        const sched = getLine(active.line)!
        const lines = tooltipLines(active)
        const w = Math.max(...lines.map((line) => line.length)) * 6.4 + 18
        const h = lines.length === 2 ? 40 : 25
        const x = xAt(active.km, sched.lengthKm)
        const boxX = Math.min(Math.max(x - w / 2, 4), W - w - 4)
        const boxY = active.line === 'orange' ? ROW_Y.orange + 8 : ROW_Y.aqua - 8 - h
        return (
          <g pointerEvents="none" aria-hidden="true">
            <rect x={boxX} y={boxY} width={w} height={h} rx={6} fill="var(--c-surface)" stroke="var(--c-border-strong)" />
            {lines.map((line, i) => (
              <text
                key={i}
                x={boxX + 9}
                y={boxY + (lines.length === 2 ? (i === 0 ? 16 : 32) : 17)}
                fontSize={i === 0 ? 11 : 10}
                fontWeight={i === 0 ? 600 : 400}
                fill={i === 0 ? 'var(--c-ink)' : 'var(--c-ink-soft)'}
              >
                {line}
              </text>
            ))}
          </g>
        )
      })()}
      {/* The hint scales with the svg, so on phones it would be a smear; there the tap target speaks for itself. */}
      <text x={PAD} y={18} fill="var(--c-ink-faint)" fontSize={10} className="max-sm:hidden">
        Hover or tap a train for its next stop
      </text>
      {trains.length === 0 && (
        <text x={W / 2} y={90} textAnchor="middle" fill="var(--c-ink-soft)" fontSize={13}>
          No trains on the track — service runs 06:00 to 22:00
        </text>
      )}
    </svg>
    </div>
  )
}