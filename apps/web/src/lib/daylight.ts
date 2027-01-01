/**
 * The day/night curve shared by the 3D city and the 2D map: a piecewise
 * linear daylight factor for an hour of the India day. It lives outside the
 * city chunk so the map page can dim its basemap at night without importing
 * three.js.
 */
export const DAY_STOPS: [number, number][] = [
  [0, 0],
  [4.5, 0],
  [6, 0.3],
  [8, 1],
  [16.5, 1],
  [18.5, 0.55],
  [20, 0.12],
  [21, 0],
  [24, 0],
]

/** Daylight factor 0..1 for an hour of the India day (piecewise linear). */
export function daylightAt(hour: number): number {
  const h = ((hour % 24) + 24) % 24
  for (let i = 0; i < DAY_STOPS.length - 1; i += 1) {
    const [h0, v0] = DAY_STOPS[i]
    const [h1, v1] = DAY_STOPS[i + 1]
    if (h >= h0 && h <= h1) {
      const t = h1 === h0 ? 0 : (h - h0) / (h1 - h0)
      return v0 + (v1 - v0) * t
    }
  }
  return 0
}

/** Night factor 0..1: 0 in full day, 1 in full night. */
export function nightFactorAt(hour: number): number {
  return 1 - daylightAt(hour)
}