import { getLines, getStation, getStations, mapData } from '@twin/shared'
import type { ApiFlow } from '../../lib/api'

/** Only the busiest journeys get a stream, so the map stays readable. */
export const TOP_STREAMS = 12

/** Sub-path for a circle: two half arcs from (cx - r, cy). */
function circlePath(cx: number, cy: number, r: number): string {
  return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`
}

/** A gentle arc between two stations, bowed away from the straight line. */
function curvedPath(x1: number, y1: number, x2: number, y2: number, bend = 0.16): string {
  const dx = x2 - x1
  const dy = y2 - y1
  const len = Math.hypot(dx, dy) || 1
  const mx = (x1 + x2) / 2
  const my = (y1 + y2) / 2
  const cx = mx + (-dy / len) * len * bend
  const cy = my + (dx / len) * len * bend
  return `M${x1.toFixed(1)} ${y1.toFixed(1)}Q${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`
}

/**
 * The flow map: city and lines as the background, station dots sized by
 * entries + exits, and the 12 strongest pairs drawn as dashed streams whose
 * dashes travel from origin to destination (`.flow-stream`). With the Pause
 * control the animation stops; under prefers-reduced-motion the streams are
 * static dashed lines, so the picture stays readable either way.
 */
export function FlowMap({ flow, paused }: { flow: ApiFlow; paused: boolean }) {
  const [vx, vy, vw, vh] = mapData.viewBox
  const lines = getLines()
  const stations = getStations()

  const flowByStation = new Map<string, number>(flow.stations.map((s) => [s.id, s.entries + s.exits]))
  const maxFlow = Math.max(1, ...flowByStation.values())
  // Only the TOP_STREAMS busiest pairs get a stream, so the map stays readable
  // even when an hour records far more journeys than that.
  const topPairs = [...flow.pairs].sort((a, b) => b.count - a.count).slice(0, TOP_STREAMS)
  const maxCount = Math.max(1, ...flow.pairs.map((p) => p.count))

  // Names on the interchanges and the busiest stations, skipping any whose dot sits
  // close to a name already kept, so the crowded centre does not turn into a blur.
  const labelCandidates = [
    ...stations.filter((s) => s.interchange),
    ...[...stations].sort((a, b) => (flowByStation.get(b.id) ?? 0) - (flowByStation.get(a.id) ?? 0)).slice(0, 6),
  ]
  const labeled = [] as typeof stations
  for (const s of labelCandidates) {
    if (labeled.some((t) => Math.hypot(t.x - s.x, t.y - s.y) < 100)) continue
    labeled.push(s)
  }

  // Roads merge into one path per stroke width, like the MiniMap.
  const roadWidths = new Map<number, string>()
  for (const road of mapData.roads) {
    const w = road.class === 'major' ? 3 : road.class === 'primary' ? 2 : 1.2
    roadWidths.set(w, (roadWidths.get(w) ?? '') + road.d)
  }
  const lakesPath = mapData.water.filter((w) => w.kind === 'lake').map((w) => w.d).join('')
  const riversPath = mapData.water.filter((w) => w.kind !== 'lake').map((w) => w.d).join('')

  return (
    <svg
      viewBox={`${vx} ${vy} ${vw} ${vh}`}
      className={`mx-auto h-auto max-h-[70vh] w-full max-w-4xl ${paused ? 'flow-paused' : ''}`}
      role="img"
      aria-label="Map of Nagpur showing passenger flow between stations. Dot size is entries plus exits; dashed streams show the 12 strongest station pairs."
    >
      <path d={mapData.city} fill="none" stroke="var(--c-border-strong)" strokeWidth={3} strokeDasharray="12 7" />
      {[...roadWidths].map(([w, d]) => (
        <path key={w} d={d} fill="none" stroke="var(--c-border-strong)" strokeWidth={w} strokeLinecap="round" />
      ))}
      <path d={lakesPath} fill="var(--c-water)" fillOpacity={0.8} />
      <path d={riversPath} fill="none" stroke="var(--c-water)" strokeWidth={3} strokeLinecap="round" strokeOpacity={0.9} />
      {lines.map((line) => (
        <polyline
          key={line.id}
          points={line.points.map(([px, py]) => `${px},${py}`).join(' ')}
          fill="none"
          stroke={line.color}
          strokeWidth={7}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {topPairs.map((pair) => {
        const from = getStation(pair.from)
        const to = getStation(pair.to)
        if (from === undefined || to === undefined) return null
        const ratio = pair.count / maxCount
        return (
          <path
            key={`${pair.from}-${pair.to}`}
            d={curvedPath(from.x, from.y, to.x, to.y)}
            className="flow-stream"
            fill="none"
            stroke="var(--c-accent)"
            strokeWidth={1.5 + 4.5 * ratio}
            strokeOpacity={0.3 + 0.5 * ratio}
            strokeLinecap="round"
            strokeDasharray="6 6"
          />
        )
      })}
      {stations.map((s) => (
        <circle
          key={s.id}
          cx={s.x}
          cy={s.y}
          r={4 + 5 * Math.min(1, (flowByStation.get(s.id) ?? 0) / maxFlow)}
          fill="var(--c-accent)"
          fillOpacity={0.85}
          stroke="var(--c-ink-faint)"
          strokeWidth={2}
        />
      ))}
      {labeled.map((s) => (
        <text
          key={s.id}
            x={s.x}
            y={s.y - 12}
            textAnchor="middle"
            fontSize={22}
            fontWeight={600}
            fill="var(--c-ink)"
            stroke="var(--c-surface)"
            strokeWidth={4}
            paintOrder="stroke"
          >
            {s.name}
          </text>
        ))}
    </svg>
  )
}