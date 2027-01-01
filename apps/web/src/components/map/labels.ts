/** Geometry of the station names: constant on-screen size, placed so names never overlap. */

/** On-screen size of a station name, in CSS pixels, at every zoom level. */
export const LABEL_PX = 10

/** World-unit font size for names so they measure LABEL_PX on screen at scale `scale` and zoom `k`. */
export function labelFont(scale: number, zoom: number): number {
  return LABEL_PX / Math.max(0.0001, scale * zoom)
}

export interface LabelInput {
  id: string
  name: string
  x: number
  y: number
  passengers: number | null
}

export interface PlacedLabel {
  id: string
  /** Top-left corner of the text box, in map units. */
  x: number
  y: number
  /** Estimated box width and height, in map units. */
  width: number
  height: number
}

const CHAR_RATIO = 0.62 // average glyph advance as a fraction of the font size
/** Gap kept between neighbouring names, as a fraction of the font size, so the
 *  on-screen gap stays the same at every zoom level. */
const PAD_RATIO = 0.35

interface Box {
  x: number
  y: number
  w: number
  h: number
}

function overlapArea(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return w > 0 && h > 0 ? w * h : 0
}

/** Radius of a station dot from its passenger count, in map units. */
export function stationRadius(passengers: number | null, maxPassengers: number): number {
  const ratio = Math.min(1, (passengers ?? 0) / Math.max(1, maxPassengers))
  return 4 + 4 * ratio
}

/**
 * Greedy placement: every name tries a list of positions around its station and
 * takes the cleanest one — no overlap with placed names, then inside the map,
 * then clear of other station dots. A name with no clean spot is hidden (its dot
 * stays), and reappears once the map is zoomed in.
 */
export function placeStationLabels(
  stations: LabelInput[],
  maxPassengers: number,
  font: number,
  bounds?: { x: number; y: number; width: number; height: number },
): PlacedLabel[] {
  const charW = font * CHAR_RATIO
  const boxH = font * 1.35
  const pad = font * PAD_RATIO
  const circles = stations.map((s) => ({ id: s.id, x: s.x, y: s.y, r: stationRadius(s.passengers, maxPassengers) }))
  const placed: PlacedLabel[] = []
  for (const s of stations) {
    const own = circles.find((c) => c.id === s.id)
    const r = own === undefined ? 4 : own.r
    const w = s.name.length * charW + 4
    // A ring of close positions (diagonals included), then stacked rows above,
    // below, east and west so names stay near their dot even in dense clusters.
    const candidates: [number, number][] = [
      [r + font * 0.4, -boxH / 2],
      [-r - font * 0.4 - w, -boxH / 2],
      [-w / 2, -r - font * 0.5 - boxH],
      [-w / 2, r + font * 0.5],
      [r + font * 0.4, -r - font * 0.4 - boxH],
      [-r - font * 0.4 - w, -r - font * 0.4 - boxH],
      [r + font * 0.4, r + font * 0.5],
      [-r - font * 0.4 - w, r + font * 0.5],
      [-w / 2, -r - font * 1.8 - boxH],
      [-w / 2, r + font * 1.8],
    ]
    for (const row of [-1.5, -0.5, 0.5, 1.5]) {
      candidates.push([r + font * 0.4 + font * 0.8, row * boxH - boxH / 2])
      candidates.push([-r - font * 0.4 - w - font * 0.8, row * boxH - boxH / 2])
    }
    for (let k = 0; k < 3; k++) {
      const step = boxH + font * 0.4
      candidates.push([-w / 2, -r - font * 0.5 - boxH - k * step])
      candidates.push([-w / 2, r + font * 0.5 + k * step])
    }
    candidates.push([r + font * 0.4 + w * 1.5, -boxH / 2])
    candidates.push([-r - font * 0.4 - w * 1.5, -boxH / 2])
    const score = (box: Box) => {
      let names = 0
      for (const p of placed) {
        names += overlapArea(box, { x: p.x - pad, y: p.y - pad, w: p.width + pad * 2, h: p.height + pad * 2 })
      }
      let dots = 0
      for (const c of circles) {
        if (c.id === s.id) continue
        dots += overlapArea(box, { x: c.x - c.r - 2, y: c.y - c.r - 2, w: c.r * 2 + 4, h: c.r * 2 + 4 })
      }
      let outside = 0
      if (bounds !== undefined) {
        if (
          box.x < bounds.x ||
          box.y < bounds.y ||
          box.x + box.w > bounds.x + bounds.width ||
          box.y + box.h > bounds.y + bounds.height
        )
          outside = 1
      }
      return { names, dots, outside }
    }
    // Pick the candidate that collides least with other names (never allowed when a
    // clean spot exists), then one that stays on the map, then with other dots.
    let best: { dx: number; dy: number; names: number; dots: number; outside: number } | null = null
    for (const [dx, dy] of candidates) {
      const box: Box = { x: s.x + dx, y: s.y + dy, w, h: boxH }
      const { names, dots, outside } = score(box)
      const better =
        best === null ||
        names < best.names ||
        (names === best.names && (outside < best.outside || (outside === best.outside && dots < best.dots)))
      if (better) best = { dx, dy, names, dots, outside }
    }
    const chosen = best ?? { dx: candidates[0][0], dy: candidates[0][1], names: 0, dots: 0, outside: 0 }
    // No clean spot (every candidate covers another name) or no spot inside the map:
    // hide this name. Zooming in shrinks names in world units, so hidden names reappear.
    if (chosen.names > 0 || chosen.outside > 0) continue
    placed.push({ id: s.id, x: s.x + chosen.dx, y: s.y + chosen.dy, width: w, height: boxH })
  }
  return placed
}