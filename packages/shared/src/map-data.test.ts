import { describe, expect, it } from 'vitest'
import {
  getLine,
  getLines,
  getSite,
  getSites,
  getStation,
  getStations,
  getStationLineEntries,
  isSiteId,
  isStationId,
  mapData,
  metroData,
} from './map-data'

describe('map data access', () => {
  it('lists all 37 stations with their lines', () => {
    const stations = getStations()
    expect(stations.length).toBe(37)
    const sitabuldi = getStation('sitabuldi')
    expect(sitabuldi).toBeDefined()
    expect(sitabuldi?.lines).toEqual(['orange', 'aqua'])
    expect(sitabuldi?.interchange).toBe(true)
    expect(getStation('no-such-station')).toBeUndefined()
  })

  it('exposes both lines with their station counts', () => {
    expect(metroData.lines.length).toBe(2)
    expect(getLines().length).toBe(2)
    const orange = getLine('orange')
    const aqua = getLine('aqua')
    expect(orange?.stations.length).toBe(18)
    expect(aqua?.stations.length).toBe(20)
    expect(orange?.color).toBe('#f97316')
    expect(aqua?.color).toBe('#06b6d4')
  })

  it('lists the 12 sites and separates them from stations', () => {
    expect(getSites().length).toBe(12)
    expect(getSite('site-dharampeth')).toBeDefined()
    expect(isSiteId('site-dharampeth')).toBe(true)
    expect(isSiteId('sitabuldi')).toBe(false)
    expect(isSiteId('no-such-site')).toBe(false)
    expect(isStationId('sitabuldi')).toBe(true)
    expect(isStationId('site-dharampeth')).toBe(false)
  })

  it('interchange stations have one entry per line', () => {
    const entries = getStationLineEntries('sitabuldi')
    expect(entries.length).toBe(2)
    expect(entries.map((entry) => entry.line).sort()).toEqual(['aqua', 'orange'])
    expect(getStationLineEntries('khapri').length).toBe(1)
  })

  it('validates the map data shapes', () => {
    expect(mapData.viewBox).toEqual([0, 0, 1090, 1162])
    expect(mapData.unitsPerKm).toBe(50)
    expect(mapData.roads.length).toBe(83)
    expect(mapData.water.length).toBe(10)
    expect(mapData.city.length).toBeGreaterThan(0)
  })
})