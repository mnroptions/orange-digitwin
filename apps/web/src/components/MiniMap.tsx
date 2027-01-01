import { getLines, getSites, getStations, mapData } from '@twin/shared'

/** A small static map of both metro lines, drawn from the real map data. */
export function MiniMap() {
  const [x, y, width, height] = mapData.viewBox
  const lines = getLines()
  const stations = getStations()
  const sites = getSites()

  // Station dots and site markers never overlap, so they merge into a few paths:
  // identical pixels, far fewer draw operations for low-CPU machines.
  const interchangePath = stations
    .filter((s) => s.interchange)
    .map((s) => circlePath(s.x, s.y, 9))
    .join('')
  const stationPath = stations
    .filter((s) => !s.interchange)
    .map((s) => circlePath(s.x, s.y, 6))
    .join('')
  const sitePath = sites.map((site) => rotatedSquarePath(site.x, site.y, 5)).join('')

  // All roads share one stroke color, so roads can merge into one path per stroke
  // width (same pixels, ~80 fewer DOM nodes to build, lay out and paint — which
  // keeps first paint fast on low-CPU machines). Lakes and rivers merge the same way.
  const roadWidths = new Map<number, string>()
  for (const road of mapData.roads) {
    const w = road.class === 'major' ? 3 : road.class === 'primary' ? 2 : 1.2
    roadWidths.set(w, (roadWidths.get(w) ?? '') + road.d)
  }
  const lakesPath = mapData.water.filter((w) => w.kind === 'lake').map((w) => w.d).join('')
  const riversPath = mapData.water.filter((w) => w.kind !== 'lake').map((w) => w.d).join('')

  return (
    <svg
      viewBox={`${x} ${y} ${width} ${height}`}
      className="h-auto w-full"
      role="img"
      aria-label="Map of Nagpur with the Orange and Aqua metro lines"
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
      <path d={sitePath} fill="var(--c-warning)" />
      <path d={stationPath} fill="var(--c-surface)" stroke="var(--c-ink-faint)" strokeWidth={2.5} />
      <path d={interchangePath} fill="var(--c-surface)" stroke="var(--c-ink-faint)" strokeWidth={2.5} />
    </svg>
  )
}

/** Sub-path for a circle: two half arcs from (cx - r, cy). */
function circlePath(cx: number, cy: number, r: number): string {
  return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`
}

/** Sub-path for a square of half-size `h` rotated 45° about (cx, cy), baked into coordinates. */
function rotatedSquarePath(cx: number, cy: number, h: number): string {
  const c = Math.SQRT1_2
  const corners: [number, number][] = [
    [-h, -h],
    [h, -h],
    [h, h],
    [-h, h],
  ].map(([dx, dy]) => [cx + c * dx - c * dy, cy + c * dx + c * dy])
  const [p0, p1, p2, p3] = corners
  return `M${p0[0]} ${p0[1]}L${p1[0]} ${p1[1]}L${p2[0]} ${p2[1]}L${p3[0]} ${p3[1]}Z`
}