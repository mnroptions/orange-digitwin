/**
 * SVG path parsing and small geometry helpers for the 3D city scene.
 *
 * The map data only uses absolute M (move), L (line) and Z (close)
 * commands, so the parser is deliberately small.
 */

export interface SvgPolyline {
  points: [number, number][]
  closed: boolean
}

const COMMAND_RE = /[MLZmlz]|-?\d*\.?\d+/g

function isNumberToken(token: string | undefined): token is string {
  return token !== undefined && /^-?\d/.test(token)
}

/** Parse the M/L/Z subset of SVG path data into polylines. */
export function parsePath(d: string): SvgPolyline[] {
  const tokens = d.match(COMMAND_RE) ?? []
  const polys: SvgPolyline[] = []
  let current: [number, number][] = []

  const flushOpen = (): void => {
    if (current.length > 0) {
      polys.push({ points: current, closed: false })
      current = []
    }
  }

  let i = 0
  while (i < tokens.length) {
    const token = tokens[i]
    i += 1
    const upper = token.toUpperCase()
    if (upper === 'M') {
      flushOpen()
      if (!isNumberToken(tokens[i]) || !isNumberToken(tokens[i + 1])) {
        throw new Error('Malformed path: M without coordinates')
      }
      current = [[Number(tokens[i]), Number(tokens[i + 1])]]
      i += 2
      // Extra coordinate pairs after M are implicit line segments.
      while (isNumberToken(tokens[i]) && isNumberToken(tokens[i + 1])) {
        current.push([Number(tokens[i]), Number(tokens[i + 1])])
        i += 2
      }
    } else if (upper === 'L') {
      while (isNumberToken(tokens[i]) && isNumberToken(tokens[i + 1])) {
        current.push([Number(tokens[i]), Number(tokens[i + 1])])
        i += 2
      }
    } else if (upper === 'Z') {
      if (current.length > 1) polys.push({ points: current, closed: true })
      current = []
    } else {
      throw new Error(`Unsupported path command: ${token}`)
    }
  }
  flushOpen()
  return polys
}

/** Even-odd ray casting point-in-polygon test in map coordinates. */
export function pointInPolygon(x: number, y: number, poly: [number, number][]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0]
    const yi = poly[i][1]
    const xj = poly[j][0]
    const yj = poly[j][1]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside
    }
  }
  return inside
}

function pointSegmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const lenSq = dx * dx + dy * dy
  let t = lenSq === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / lenSq
  t = Math.max(0, Math.min(1, t))
  const cx = ax + t * dx
  const cy = ay + t * dy
  return Math.hypot(px - cx, py - cy)
}

/** Shortest distance from a point to a polyline (map coordinates). */
export function distanceToPolyline(x: number, y: number, points: [number, number][], closed: boolean): number {
  if (points.length === 0) return Number.POSITIVE_INFINITY
  if (points.length === 1) return Math.hypot(x - points[0][0], y - points[0][1])
  let best = Number.POSITIVE_INFINITY
  const limit = closed ? points.length : points.length - 1
  for (let i = 0; i < limit; i += 1) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    best = Math.min(best, pointSegmentDistance(x, y, a[0], a[1], b[0], b[1]))
  }
  return best
}

export interface SamplePoint {
  x: number
  y: number
  /** Unit direction of travel along the polyline. */
  dx: number
  dy: number
}

/** Walk a polyline and emit points every `step` units, with direction. */
export function sampleAlong(points: [number, number][], step: number, closed: boolean): SamplePoint[] {
  const out: SamplePoint[] = []
  if (points.length < 2 || step <= 0) return out
  let carry = 0
  const limit = closed ? points.length : points.length - 1
  let px = points[0][0]
  let py = points[0][1]
  for (let i = 1; i <= limit; i += 1) {
    const q = points[i % points.length]
    const dx = q[0] - px
    const dy = q[1] - py
    const segLen = Math.hypot(dx, dy)
    if (segLen === 0) continue
    const ux = dx / segLen
    const uy = dy / segLen
    while (carry < segLen) {
      out.push({ x: px + ux * carry, y: py + uy * carry, dx: ux, dy: uy })
      carry += step
    }
    carry -= segLen
    px = q[0]
    py = q[1]
  }
  return out
}