import { describe, expect, it } from 'vitest'
import { getStations, getLines, mapData } from '@twin/shared'
import { generateBlocks, buildBlocks } from './blocks'
import { createScene } from './scene'
import { parsePath, pointInPolygon, distanceToPolyline } from './path'

describe('generateBlocks', () => {
  it('is deterministic for a given seed', () => {
    expect(generateBlocks(42)).toEqual(generateBlocks(42))
  })

  it('changes with the seed', () => {
    expect(JSON.stringify(generateBlocks(1))).not.toBe(JSON.stringify(generateBlocks(2)))
  })

  it('places every block inside the city border', () => {
    const city = parsePath(mapData.city).filter(p => p.points.length >= 3)
    for (const b of generateBlocks()) {
      expect(city.some(poly => pointInPolygon(b.x, b.z, poly.points))).toBe(true)
    }
  })

  it('stays away from the viaduct corridor and stations', () => {
    const tracks = getLines().map(l => l.points.map(p => [p[0], p[1]] as [number, number]))
    const stationPoints = getStations().map(s => [s.x, s.y] as [number, number])
    for (const b of generateBlocks()) {
      // The corridor follows each line's full polyline, not just its stops.
      for (const pts of tracks) {
        expect(distanceToPolyline(b.x, b.z, pts, false)).toBeGreaterThanOrEqual(17)
      }
      for (const [sx, sz] of stationPoints) {
        expect(Math.hypot(b.x - sx, b.z - sz)).toBeGreaterThanOrEqual(10)
      }
    }
  })

  it('keeps blocks apart and at sane heights', () => {
    const blocks = generateBlocks()
    expect(blocks.length).toBeGreaterThan(50)
    for (const b of blocks) {
      expect(b.h).toBeGreaterThan(5)
      expect(b.h).toBeLessThanOrEqual(52)
      expect(b.w).toBeGreaterThan(0)
      expect(b.d).toBeGreaterThan(0)
    }
    for (let i = 0; i < blocks.length; i += 1) {
      for (let j = i + 1; j < blocks.length; j += 1) {
        expect(Math.hypot(blocks[i].x - blocks[j].x, blocks[i].z - blocks[j].z)).toBeGreaterThanOrEqual(26)
      }
    }
  })
})

describe('buildBlocks', () => {
  it('creates one instance per block and survives palette changes', () => {
    const layer = buildBlocks()
    expect(layer.mesh.count).toBe(layer.blockCount)
    expect(layer.blockCount).toBe(generateBlocks().length)
    const palette = createScene().applyTime(12, false)
    expect(() => layer.applyPalette(palette)).not.toThrow()
    layer.dispose()
  })
})