import { z } from 'zod'
import mapJson from '../../../data/map.json'
import metroJson from '../../../data/metro.json'
import type { Line, LineId, Site, Station, StationOnLine } from './types'

const number3 = z.tuple([z.number(), z.number(), z.number()])

const stationSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  nameMr: z.string(),
  lat: z.number(),
  lon: z.number(),
  x: z.number(),
  y: z.number(),
  km: z.number(),
  opened: z.string(),
  layout: z.string(),
  interchange: z.boolean(),
})

const lineSchema = z.object({
  id: z.enum(['orange', 'aqua']),
  name: z.string(),
  color: z.string(),
  lengthKm: z.number().positive(),
  points: z.array(number3),
  stations: z.array(stationSchema).min(2),
})

const metroSchema = z.object({
  credit: z.string(),
  checked: z.string(),
  lines: z.array(lineSchema).length(2),
})

const siteSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  lat: z.number(),
  lon: z.number(),
  x: z.number(),
  y: z.number(),
})

const roadSchema = z.object({
  name: z.string(),
  class: z.enum(['major', 'primary', 'secondary']),
  d: z.string(),
})

const waterSchema = z.object({
  name: z.string(),
  kind: z.enum(['lake', 'river']),
  d: z.string(),
  label: z.tuple([z.number(), z.number()]).optional(),
})

const mapSchema = z.object({
  credit: z.string(),
  viewBox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  unitsPerKm: z.number().positive(),
  city: z.string(),
  roads: z.array(roadSchema),
  water: z.array(waterSchema),
  sites: z.array(siteSchema).min(1),
})

export interface MapData {
  credit: string
  viewBox: [number, number, number, number]
  unitsPerKm: number
  city: string
  roads: { name: string; class: 'major' | 'primary' | 'secondary'; d: string }[]
  water: { name: string; kind: 'lake' | 'river'; d: string; label?: [number, number] }[]
  sites: Site[]
}

export const mapData: MapData = mapSchema.parse(mapJson)
export const metroData = metroSchema.parse(metroJson)

const stationIndex = new Map<string, Station>()
const lineStations = new Map<LineId, StationOnLine[]>()
const stationLineEntries = new Map<string, StationOnLine[]>()
const siteIndex = new Map<string, Site>()

for (const line of metroData.lines) {
  const perLine: StationOnLine[] = []
  for (const s of line.stations) {
    const entry: StationOnLine = {
      id: s.id,
      name: s.name,
      nameMr: s.nameMr,
      line: line.id,
      lat: s.lat,
      lon: s.lon,
      x: s.x,
      y: s.y,
      km: s.km,
      opened: s.opened,
      layout: s.layout,
      interchange: s.interchange,
    }
    perLine.push(entry)
    const entries = stationLineEntries.get(s.id)
    if (entries) entries.push(entry)
    else stationLineEntries.set(s.id, [entry])
    const known = stationIndex.get(s.id)
    if (known) known.lines.push(line.id)
    else {
      stationIndex.set(s.id, {
        id: s.id,
        name: s.name,
        nameMr: s.nameMr,
        lines: [line.id],
        x: s.x,
        y: s.y,
        lat: s.lat,
        lon: s.lon,
        interchange: s.interchange,
      })
    }
  }
  lineStations.set(line.id, perLine)
}

for (const s of mapData.sites) siteIndex.set(s.id, s)

export function getStations(): Station[] {
  return [...stationIndex.values()]
}

export function getStation(id: string): Station | undefined {
  return stationIndex.get(id)
}

export function isStationId(id: string): boolean {
  return stationIndex.has(id)
}

export function getLine(id: LineId): Line | undefined {
  const line = metroData.lines.find((l) => l.id === id)
  if (!line) return undefined
  return {
    id: line.id,
    name: line.name,
    color: line.color,
    lengthKm: line.lengthKm,
    points: line.points,
    stations: lineStations.get(line.id) ?? [],
  }
}

export function getLines(): Line[] {
  return metroData.lines.map((line) => getLine(line.id)!)
}

export function getLineStations(lineId: LineId): StationOnLine[] {
  return lineStations.get(lineId) ?? []
}

export function getStationLineEntries(id: string): StationOnLine[] {
  return stationLineEntries.get(id) ?? []
}

export function getSites(): Site[] {
  return mapData.sites
}

export function getSite(id: string): Site | undefined {
  return siteIndex.get(id)
}

export function isSiteId(id: string): boolean {
  return siteIndex.has(id)
}