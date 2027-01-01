import { describe, expect, it } from 'vitest'
import { getLines } from '@twin/shared'
import { LABEL_PX, labelFont, placeStationLabels, stationRadius, type LabelInput } from './labels'

function realStations(): LabelInput[] {
  const seen = new Set<string>()
  const out: LabelInput[] = []
  for (const line of getLines()) {
    for (const s of line.stations) {
      if (seen.has(s.id)) continue
      seen.add(s.id)
      out.push({ id: s.id, name: s.name, x: s.x, y: s.y, passengers: 500 })
    }
  }
  return out
}

function boxesOverlap(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
}

describe('label geometry', () => {
  it('keeps names the same size on screen at any zoom', () => {
    expect(labelFont(1, 1)).toBe(LABEL_PX)
    expect(labelFont(0.5, 2)).toBe(LABEL_PX)
    expect(labelFont(2, 0.5)).toBe(LABEL_PX)
  })

  it('sizes station dots by passenger count', () => {
    expect(stationRadius(0, 100)).toBe(4)
    expect(stationRadius(100, 100)).toBe(8)
    expect(stationRadius(null, 100)).toBe(4)
  })

  it('never overlaps two names at the first zoom level', () => {
    const stations = realStations()
    expect(stations.length).toBe(37)
    const bounds = { x: 0, y: 0, width: 1090, height: 1162 }
    const placed = placeStationLabels(stations, 500, labelFont(0.5, 1), bounds)
    expect(placed.length).toBeGreaterThan(0)
    expect(placed.length).toBeLessThanOrEqual(stations.length)
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        expect(boxesOverlap(placed[i], placed[j])).toBe(false)
      }
      expect(placed[i].x).toBeGreaterThanOrEqual(bounds.x)
      expect(placed[i].y).toBeGreaterThanOrEqual(bounds.y)
      expect(placed[i].x + placed[i].width).toBeLessThanOrEqual(bounds.x + bounds.width)
      expect(placed[i].y + placed[i].height).toBeLessThanOrEqual(bounds.y + bounds.height)
    }
  })

  it('shows every name once the map is zoomed in', () => {
    const stations = realStations()
    const bounds = { x: 0, y: 0, width: 1090, height: 1162 }
    const placed = placeStationLabels(stations, 500, labelFont(0.5, 4), bounds)
    expect(placed.length).toBe(37)
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        expect(boxesOverlap(placed[i], placed[j])).toBe(false)
      }
    }
    for (const label of placed) {
      for (const s of stations) {
        if (s.id === label.id) continue
        const r = stationRadius(s.passengers, 500)
        const dot = { x: s.x - r - 2, y: s.y - r - 2, width: r * 2 + 4, height: r * 2 + 4 }
        expect(boxesOverlap(label, dot)).toBe(false)
      }
    }
  })

  it('still places names when stations pile on one point', () => {
    const crowded: LabelInput[] = Array.from({ length: 12 }, (_, i) => ({
      id: `s${i}`,
      name: `Station ${i}`,
      x: 100,
      y: 100,
      passengers: 10,
    }))
    const placed = placeStationLabels(crowded, 10, labelFont(1, 1), { x: 0, y: 0, width: 1090, height: 1162 })
    expect(placed.length).toBeGreaterThan(0)
    expect(placed.length).toBeLessThanOrEqual(12)
    for (const p of placed) {
      expect(Number.isFinite(p.x)).toBe(true)
      expect(Number.isFinite(p.y)).toBe(true)
    }
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        expect(boxesOverlap(placed[i], placed[j])).toBe(false)
      }
    }
  })
})