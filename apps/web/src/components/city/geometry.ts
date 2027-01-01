/**
 * Geometry builders for the 3D city: flat ribbons for roads and
 * border lines, and deck slabs with sides for the viaducts.
 *
 * All builders work directly in map coordinates: world X = map X and
 * world Z = map Y, with Y as height.
 */
import * as THREE from 'three'

export interface RibbonSpec {
  points: [number, number][]
  width: number
  closed: boolean
}

function pushQuad(
  positions: number[],
  normals: number[],
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number],
  d: [number, number, number],
  normal: [number, number, number]
): void {
  // Two triangles: a,b,c and a,c,d. Normals are explicit so winding does not matter.
  const tri = (p: [number, number, number], q: [number, number, number], r: [number, number, number]): void => {
    positions.push(...p, ...q, ...r)
    normals.push(...normal, ...normal, ...normal)
  }
  tri(a, b, c)
  tri(a, c, d)
}

/** Flat ribbon along a polyline at height y, e.g. for roads and rivers. */
export function ribbonGeometry(specs: RibbonSpec[], y: number): THREE.BufferGeometry {
  const positions: number[] = []
  const normals: number[] = []
  for (const spec of specs) {
    const { points, width, closed } = spec
    if (points.length < 2) continue
    const half = width / 2
    const limit = closed ? points.length : points.length - 1
    for (let i = 0; i < limit; i += 1) {
      const p0 = points[i]
      const p1 = points[(i + 1) % points.length]
      const dx = p1[0] - p0[0]
      const dy = p1[1] - p0[1]
      const len = Math.hypot(dx, dy)
      if (len < 1e-6) continue
      // Perpendicular in map space; map (x, y) -> world (x, 0, y).
      const nx = -dy / len
      const nz = dx / len
      const a: [number, number, number] = [p0[0] + nx * half, y, p0[1] + nz * half]
      const b: [number, number, number] = [p0[0] - nx * half, y, p0[1] - nz * half]
      const c: [number, number, number] = [p1[0] - nx * half, y, p1[1] - nz * half]
      const d: [number, number, number] = [p1[0] + nx * half, y, p1[1] + nz * half]
      pushQuad(positions, normals, a, b, c, d, [0, 1, 0])
    }
  }
  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  return geom
}

/** Slab with thickness: top face, two long sides and end caps, for viaduct decks. */
export function deckGeometry(specs: RibbonSpec[], top: number, bottom: number): THREE.BufferGeometry {
  const positions: number[] = []
  const normals: number[] = []
  for (const spec of specs) {
    const { points, width, closed } = spec
    if (points.length < 2) continue
    const half = width / 2
    const limit = closed ? points.length : points.length - 1
    for (let i = 0; i < limit; i += 1) {
      const p0 = points[i]
      const p1 = points[(i + 1) % points.length]
      const dx = p1[0] - p0[0]
      const dy = p1[1] - p0[1]
      const len = Math.hypot(dx, dy)
      if (len < 1e-6) continue
      const ux = dx / len
      const uz = dy / len // map (x, y) -> world (x, 0, y)
      const nx = -uz
      const nz = ux
      // Eight corners of this segment's box.
      const aT: [number, number, number] = [p0[0] + nx * half, top, p0[1] + nz * half]
      const bT: [number, number, number] = [p0[0] - nx * half, top, p0[1] - nz * half]
      const cT: [number, number, number] = [p1[0] - nx * half, top, p1[1] - nz * half]
      const dT: [number, number, number] = [p1[0] + nx * half, top, p1[1] + nz * half]
      const aB: [number, number, number] = [aT[0], bottom, aT[2]]
      const bB: [number, number, number] = [bT[0], bottom, bT[2]]
      const cB: [number, number, number] = [cT[0], bottom, cT[2]]
      const dB: [number, number, number] = [dT[0], bottom, dT[2]]
      // Top face.
      pushQuad(positions, normals, aT, bT, cT, dT, [0, 1, 0])
      // Long sides.
      pushQuad(positions, normals, aT, dT, dB, aB, [nx, 0, nz])
      pushQuad(positions, normals, bT, bB, cB, cT, [-nx, 0, -nz])
      if (!closed) {
        // End caps so the slab looks solid at the line ends.
        pushQuad(positions, normals, aT, bT, bB, aB, [-ux, 0, -uz])
        pushQuad(positions, normals, cT, dT, dB, cB, [ux, 0, uz])
      }
    }
  }
  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  return geom
}

/** Merge non-indexed position+normal geometries into one (for fewer draw calls). */
export function mergeGeometries(geoms: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const positions: number[] = []
  const normals: number[] = []
  for (const g of geoms) {
    const flat = g.index !== null ? g.toNonIndexed() : g
    const pos = flat.getAttribute('position')
    const nor = flat.getAttribute('normal')
    for (let i = 0; i < pos.count; i += 1) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i))
      if (nor) {
        normals.push(nor.getX(i), nor.getY(i), nor.getZ(i))
      } else {
        normals.push(0, 1, 0)
      }
    }
    if (flat !== g) flat.dispose()
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  return out
}