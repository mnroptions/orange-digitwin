import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { deckGeometry, mergeGeometries, ribbonGeometry } from './geometry'

describe('ribbonGeometry', () => {
  it('makes two triangles per segment', () => {
    const geom = ribbonGeometry([{ points: [[0, 0], [10, 0]], width: 2, closed: false }], 0)
    expect(geom.getAttribute('position').count).toBe(6)
  })

  it('skips degenerate segments', () => {
    const geom = ribbonGeometry([{ points: [[0, 0], [0, 0], [10, 0]], width: 2, closed: false }], 0)
    // First segment has zero length; only the second one survives.
    expect(geom.getAttribute('position').count).toBe(6)
  })

  it('places the ribbon at the given height with up-facing normals', () => {
    const geom = ribbonGeometry([{ points: [[0, 0], [10, 0]], width: 2, closed: false }], 5)
    const pos = geom.getAttribute('position')
    const nor = geom.getAttribute('normal')
    for (let i = 0; i < pos.count; i += 1) {
      expect(pos.getY(i)).toBe(5)
      expect(nor.getX(i)).toBe(0)
      expect(nor.getY(i)).toBe(1)
      expect(nor.getZ(i)).toBe(0)
    }
  })
})

describe('deckGeometry', () => {
  const quadCount = (geom: THREE.BufferGeometry): number => geom.getAttribute('position').count / 6

  it('adds top, sides and end caps for an open line', () => {
    const geom = deckGeometry([{ points: [[0, 0], [10, 0]], width: 5, closed: false }], 14, 12)
    expect(quadCount(geom)).toBe(5)
  })

  it('skips end caps for a closed loop', () => {
    const geom = deckGeometry([{ points: [[0, 0], [10, 0], [10, 10], [0, 10]], width: 5, closed: true }], 14, 12)
    // 4 segments × 3 quads (top + 2 sides), no caps.
    expect(quadCount(geom)).toBe(12)
  })

  it('spans from the bottom to the top', () => {
    const geom = deckGeometry([{ points: [[0, 0], [10, 0]], width: 5, closed: false }], 14, 12)
    const pos = geom.getAttribute('position')
    let minY = Number.POSITIVE_INFINITY
    let maxY = Number.NEGATIVE_INFINITY
    for (let i = 0; i < pos.count; i += 1) {
      minY = Math.min(minY, pos.getY(i))
      maxY = Math.max(maxY, pos.getY(i))
    }
    expect(minY).toBe(12)
    expect(maxY).toBe(14)
  })
})

describe('mergeGeometries', () => {
  it('concatenates vertex data', () => {
    const a = ribbonGeometry([{ points: [[0, 0], [10, 0]], width: 2, closed: false }], 0)
    const b = ribbonGeometry([{ points: [[0, 0], [0, 10]], width: 2, closed: false }], 0)
    const merged = mergeGeometries([a, b])
    expect(merged.getAttribute('position').count).toBe(
      a.getAttribute('position').count + b.getAttribute('position').count,
    )
    expect(merged.getAttribute('normal').count).toBe(merged.getAttribute('position').count)
  })
})