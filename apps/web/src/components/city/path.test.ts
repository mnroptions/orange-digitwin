import { describe, expect, it } from 'vitest'
import { distanceToPolyline, parsePath, pointInPolygon, sampleAlong } from './path'

describe('parsePath', () => {
  it('parses a closed polygon', () => {
    const polys = parsePath('M 0 0 L 10 0 L 10 10 Z')
    expect(polys).toHaveLength(1)
    expect(polys[0].closed).toBe(true)
    expect(polys[0].points).toEqual([[0, 0], [10, 0], [10, 10]])
  })

  it('parses several open subpaths', () => {
    const polys = parsePath('M 0 0 L 5 5 M 2 2 L 3 8')
    expect(polys).toHaveLength(2)
    expect(polys.every(p => p.closed === false)).toBe(true)
  })

  it('treats extra coordinates after M as line segments', () => {
    const polys = parsePath('M 0 0 4 4')
    expect(polys[0].points).toEqual([[0, 0], [4, 4]])
  })

  it('rejects unsupported commands', () => {
    expect(() => parsePath('C 1 2 3 4')).toThrow(/Unsupported path command/)
  })

  it('rejects malformed M', () => {
    expect(() => parsePath('M')).toThrow(/Malformed path/)
  })

  it('ignores a lone Z without points', () => {
    expect(parsePath('Z')).toEqual([])
  })
})

describe('pointInPolygon', () => {
  const square: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]]

  it('finds points inside', () => {
    expect(pointInPolygon(5, 5, square)).toBe(true)
  })

  it('finds points outside', () => {
    expect(pointInPolygon(15, 5, square)).toBe(false)
    expect(pointInPolygon(-1, -1, square)).toBe(false)
  })

  it('handles a concave polygon', () => {
    // A square with a V-shaped notch cut into its top edge.
    const l: [number, number][] = [[0, 0], [10, 0], [10, 10], [5, 4], [0, 10]]
    expect(pointInPolygon(5, 2, l)).toBe(true)
    // Inside the notch is outside the polygon.
    expect(pointInPolygon(5, 9, l)).toBe(false)
  })
})

describe('distanceToPolyline', () => {
  const seg: [number, number][] = [[0, 0], [10, 0]]

  it('measures to the middle of a segment', () => {
    expect(distanceToPolyline(5, 3, seg, false)).toBeCloseTo(3)
  })

  it('clamps to the endpoints', () => {
    expect(distanceToPolyline(-3, 4, seg, false)).toBeCloseTo(5)
  })

  it('wraps around a closed loop', () => {
    const loop: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]]
    expect(distanceToPolyline(5, -2, loop, true)).toBeCloseTo(2)
    expect(distanceToPolyline(5, 12, loop, true)).toBeCloseTo(2)
  })

  it('handles single points and empty input', () => {
    expect(distanceToPolyline(3, 4, [[0, 0]], false)).toBeCloseTo(5)
    expect(distanceToPolyline(0, 0, [], false)).toBe(Number.POSITIVE_INFINITY)
  })
})

describe('sampleAlong', () => {
  it('samples evenly along a segment', () => {
    const out = sampleAlong([[0, 0], [10, 0]], 5, false)
    expect(out.map(p => [p.x, p.y])).toEqual([[0, 0], [5, 0]])
  })

  it('carries the remainder across segments', () => {
    const out = sampleAlong([[0, 0], [6, 0], [6, 8]], 4, false)
    expect(out.map(p => [p.x, p.y])).toEqual([[0, 0], [4, 0], [6, 2], [6, 6]])
  })

  it('walks a closed loop all the way around', () => {
    const out = sampleAlong([[0, 0], [10, 0], [10, 10], [0, 10]], 5, true)
    expect(out).toHaveLength(8)
    expect(out[0]).toMatchObject({ x: 0, y: 0 })
    expect(out[out.length - 1]).toMatchObject({ x: 0, y: 5 })
  })

  it('returns nothing for degenerate input', () => {
    expect(sampleAlong([], 5, false)).toEqual([])
    expect(sampleAlong([[0, 0]], 5, false)).toEqual([])
    expect(sampleAlong([[0, 0], [0, 0], [5, 0]], 0, false)).toEqual([])
  })
})