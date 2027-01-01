import { getStations } from '@twin/shared'

/**
 * The bounding box of all metro stations plus padding, as an SVG viewBox string.
 * Small map views crop to the metro so the lines fill the picture.
 */
export function metroViewBox(padding = 40): string {
  const stations = getStations()
  if (stations.length === 0) return '0 0 100 100'
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const s of stations) {
    if (s.x < minX) minX = s.x
    if (s.x > maxX) maxX = s.x
    if (s.y < minY) minY = s.y
    if (s.y > maxY) maxY = s.y
  }
  return `${minX - padding} ${minY - padding} ${maxX - minX + 2 * padding} ${maxY - minY + 2 * padding}`
}