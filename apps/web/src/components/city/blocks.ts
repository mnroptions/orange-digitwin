/**
 * Made-up district blocks: deterministic boxes placed inside the city
 * border, away from water, tracks, stations and landmarks. They are
 * invented shapes, not real buildings (the page says so). At night a few
 * small warm windows light up on each block.
 */
import * as THREE from 'three'
import { mapData, getLines, getStations } from '@twin/shared'
import { parsePath, pointInPolygon, distanceToPolyline } from './path'
import type { Palette } from './scene'

export interface Block {
  x: number
  z: number
  w: number
  h: number
  d: number
  shade: number
  /** Index into the plaster palette, so walls come in many warm tones. */
  tone: number
  /** Pyramid roof height; 0 keeps the block flat-roofed. */
  roofH: number
}

export interface KeepOutCircle {
  x: number
  z: number
  r: number
}

export interface GenerateOptions {
  step?: number
  /** Grid spacing of the denser downtown pass; wider = fewer blocks. */
  denseStep?: number
  keepOut?: KeepOutCircle[]
}

/** Deterministic PRNG so the same city is generated every time. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 5), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const CITY_BOUNDS = { minX: 0, maxX: 1090, minZ: 0, maxZ: 1162 }
const CENTER_X = 545
const CENTER_Z = 581
/** Tallest block: downtown towers may rise up to this, the rest stay lower. */
const MAX_HEIGHT = 64

/**
 * District cores where the skyline may rise: Sitabuldi is the downtown
 * centre, the Zero Mile and the railway station are smaller centres.
 * Blocks near a core can grow into towers; everywhere else stays low.
 */
const DISTRICTS = [
  { name: 'Sitabuldi', radius: 170, boost: 26 },
  { name: 'Zero Mile Freedom Park', radius: 120, boost: 14 },
  { name: 'Nagpur Railway Station', radius: 110, boost: 12 },
]

/** Five warm wall tones: sand, cream, peach, ochre and terracotta. */
const PLASTER = ['#ecd9bd', '#f2e4cf', '#e7b39b', '#d9a26a', '#c47a5e']
const PLASTER_COLORS = PLASTER.map(c => new THREE.Color(c))

/** 0 far from every district core, up to ~1 inside the strongest one. */
function districtFactor(x: number, z: number, cores: { x: number; z: number; radius: number; boost: number }[]): number {
  let best = 0
  for (const d of cores) {
    const dd = Math.hypot(x - d.x, z - d.z)
    if (dd < d.radius) best = Math.max(best, (1 - dd / d.radius) * (d.boost / 22))
  }
  return best
}

export function generateBlocks(seed = 20261230, options?: GenerateOptions): Block[] {
  const rand = mulberry32(seed)
  const cityPolys = parsePath(mapData.city).filter(p => p.points.length >= 3)
  const waterPolys = mapData.water.flatMap(w => parsePath(w.d)).filter(p => p.closed && p.points.length >= 3)
  const rivers = mapData.water.filter(w => w.kind === 'river').flatMap(w => parsePath(w.d))
  // Keep-out follows each line's full polyline, not just its stations, so no
  // block ever sits on top of the viaduct between two stops.
  const trackLines: [number, number][][] = getLines().map(l => l.points.map(p => [p[0], p[1]]))
  const cores = DISTRICTS.map(d => {
    const s = getStations().find(st => st.name === d.name)
    return { x: s?.x ?? CENTER_X, z: s?.y ?? CENTER_Z, radius: d.radius, boost: d.boost }
  })
  const stationPoints: [number, number][] = getStations().map(s => [s.x, s.y])
  const keepOut = options?.keepOut ?? []
  const blocks: Block[] = []
  const step = options?.step ?? 52
  for (let gx = CITY_BOUNDS.minX; gx <= CITY_BOUNDS.maxX; gx += step) {
    for (let gz = CITY_BOUNDS.minZ; gz <= CITY_BOUNDS.maxZ; gz += step) {
      const x = gx + (rand() - 0.5) * 30
      const z = gz + (rand() - 0.5) * 30
      if (!cityPolys.some(poly => pointInPolygon(x, z, poly.points))) continue
      if (waterPolys.some(poly => pointInPolygon(x, z, poly.points))) continue
      if (rivers.some(r => distanceToPolyline(x, z, r.points, r.closed) < 7)) continue
      if (trackLines.some(pts => distanceToPolyline(x, z, pts, false) < 24)) continue
      if (stationPoints.some(p => Math.hypot(p[0] - x, p[1] - z) < 14)) continue
      if (keepOut.some(c => Math.hypot(c.x - x, c.z - z) < c.r)) continue
      if (blocks.some(b => Math.hypot(b.x - x, b.z - z) < 26)) continue
      const dist = Math.hypot(x - CENTER_X, z - CENTER_Z)
      const centrality = Math.max(0, 1 - dist / 700)
      const district = districtFactor(x, z, cores)
      // Towers near the district cores, low-rise elsewhere: the skyline has
      // a centre instead of a flat field of equal boxes.
      const h = Math.min(MAX_HEIGHT, 4 + rand() * 7 + centrality * (8 + rand() * 12) + district * (6 + rand() * 14))
      blocks.push({
        x,
        z,
        w: 7 + rand() * 11,
        h,
        d: 7 + rand() * 11,
        shade: rand(),
        tone: Math.floor(rand() * PLASTER_COLORS.length),
        // Pyramid roofs only on low blocks: towers get flat roofs so the
        // skyline reads as a city, not a field of mushroom pins.
        roofH: h < 20 && rand() < 0.5 ? 2 + rand() * 2.5 : 0,
      })
    }
  }
  // A denser second pass around the city centre, so Sitabuldi reads as downtown.
  const denseStep = options?.denseStep ?? 30
  const denseRadius = 320
  for (let gx = CENTER_X - denseRadius; gx <= CENTER_X + denseRadius; gx += denseStep) {
    for (let gz = CENTER_Z - denseRadius; gz <= CENTER_Z + denseRadius; gz += denseStep) {
      const x = gx + (rand() - 0.5) * 18
      const z = gz + (rand() - 0.5) * 18
      if (!cityPolys.some(poly => pointInPolygon(x, z, poly.points))) continue
      if (waterPolys.some(poly => pointInPolygon(x, z, poly.points))) continue
      if (rivers.some(r => distanceToPolyline(x, z, r.points, r.closed) < 7)) continue
      if (trackLines.some(pts => distanceToPolyline(x, z, pts, false) < 24)) continue
      if (stationPoints.some(p => Math.hypot(p[0] - x, p[1] - z) < 14)) continue
      if (keepOut.some(c => Math.hypot(c.x - x, c.z - z) < c.r)) continue
      if (blocks.some(b => Math.hypot(b.x - x, b.z - z) < 26)) continue
      const dist = Math.hypot(x - CENTER_X, z - CENTER_Z)
      const centrality = Math.max(0, 1 - dist / 700)
      const district = districtFactor(x, z, cores)
      const h = Math.min(MAX_HEIGHT, 5 + rand() * 8 + centrality * (10 + rand() * 14) + district * (8 + rand() * 16))
      blocks.push({
        x,
        z,
        w: 6 + rand() * 9,
        h,
        d: 6 + rand() * 9,
        shade: rand(),
        tone: Math.floor(rand() * PLASTER_COLORS.length),
        roofH: h < 20 && rand() < 0.5 ? 2 + rand() * 3 : 0,
      })
    }
  }
  return blocks
}

export interface BlocksLayer {
  mesh: THREE.InstancedMesh
  windowMesh: THREE.InstancedMesh
  /** Pyramid roofs, one instance per roofed block. */
  roofMesh: THREE.InstancedMesh
  /** Paved plot under every block. */
  plotMesh: THREE.InstancedMesh
  blockCount: number
  applyPalette(palette: Palette): void
  dispose(): void
}

const matrix = new THREE.Matrix4()
const quat = new THREE.Quaternion()
const pos = new THREE.Vector3()
const scale = new THREE.Vector3()
const color = new THREE.Color()
const white = new THREE.Color('#ffffff')
const black = new THREE.Color('#000000')
/** Facade panels read as dark glass by day and warm light at night. */
const dayGlass = new THREE.Color('#41608c')
const nightWarm = new THREE.Color('#ffd28a')

export function buildBlocks(options?: { windowsPerBlock?: number; keepOut?: KeepOutCircle[]; step?: number; denseStep?: number }): BlocksLayer {
  const blocks = generateBlocks(20261230, { keepOut: options?.keepOut, step: options?.step, denseStep: options?.denseStep })
  const geom = new THREE.BoxGeometry(1, 1, 1)
  // Base colour stays white: the instance colours carry the palette,
  // so copying it into the material too would square the albedo.
  const mat = new THREE.MeshLambertMaterial({ color: '#ffffff' })
  const mesh = new THREE.InstancedMesh(geom, mat, blocks.length)
  mesh.name = 'blocks'
  for (let i = 0; i < blocks.length; i += 1) {
    const b = blocks[i]
    pos.set(b.x, b.h / 2, b.z)
    scale.set(b.w, b.h, b.d)
    matrix.compose(pos, quat, scale)
    mesh.setMatrixAt(i, matrix)
  }
  mesh.instanceMatrix.needsUpdate = true

  // Night windows: small warm boxes on the faces of the blocks.
  const windowsPerBlock = options?.windowsPerBlock ?? 5
  const windowCount = blocks.length * windowsPerBlock
  const windowMat = new THREE.MeshBasicMaterial({ color: '#ffd28a', transparent: true, opacity: 0 })
  const windowMesh = new THREE.InstancedMesh(geom, windowMat, windowCount)
  windowMesh.name = 'windows'
  windowMesh.visible = false
  const winRand = mulberry32(910233)
  for (let i = 0; i < blocks.length; i += 1) {
    const b = blocks[i]
    for (let j = 0; j < windowsPerBlock; j += 1) {
      const idx = i * windowsPerBlock + j
      const side = Math.floor(winRand() * 4)
      const fy = b.h * (0.22 + winRand() * 0.62)
      if (side === 0 || side === 1) {
        const fx = side === 0 ? b.w / 2 + 0.08 : -b.w / 2 - 0.08
        const u = (winRand() - 0.5) * b.d * 0.6
        pos.set(b.x + fx, fy, b.z + u)
        scale.set(0.3, 3.4, 3.4)
      } else {
        const fz = side === 2 ? b.d / 2 + 0.08 : -b.d / 2 - 0.08
        const u = (winRand() - 0.5) * b.w * 0.6
        pos.set(b.x + u, fy, b.z + fz)
        scale.set(3.4, 3.4, 0.3)
      }
      matrix.compose(pos, quat, scale)
      windowMesh.setMatrixAt(idx, matrix)
    }
  }
  windowMesh.instanceMatrix.needsUpdate = true

  // Every block stands on its own paved plot, so the city reads as planned
  // blocks and streets instead of boxes dropped on a lawn. The plot top sits
  // just under the road ribbon, so streets still draw over the plots.
  const plotMat = new THREE.MeshLambertMaterial({ color: '#cfc9bb' })
  const plotGeom = new THREE.PlaneGeometry(1, 1)
  const plotMesh = new THREE.InstancedMesh(plotGeom, plotMat, blocks.length)
  plotMesh.name = 'plots'
  const plotQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2)
  for (let i = 0; i < blocks.length; i += 1) {
    const b = blocks[i]
    pos.set(b.x, 0.2, b.z)
    scale.set(b.w + 5, b.d + 5, 1)
    matrix.compose(pos, plotQuat, scale)
    plotMesh.setMatrixAt(i, matrix)
  }
  plotMesh.instanceMatrix.needsUpdate = true

  // Pyramid roofs on most blocks, so the skyline is not a row of flat boxes.
  const roofed = blocks.filter(b => b.roofH > 0)
  const roofGeom = new THREE.ConeGeometry(1, 1, 4)
  const roofMat = new THREE.MeshLambertMaterial({ color: '#ffffff' })
  const roofMesh = new THREE.InstancedMesh(roofGeom, roofMat, roofed.length)
  roofMesh.name = 'roofs'
  const roofQuat = new THREE.Quaternion()
  for (let i = 0; i < roofed.length; i += 1) {
    const b = roofed[i]
    pos.set(b.x, b.h + b.roofH / 2, b.z)
    scale.set((b.w + b.d) / 2 * 1.06, b.roofH, (b.w + b.d) / 2 * 1.06)
    matrix.compose(pos, roofQuat, scale)
    roofMesh.setMatrixAt(i, matrix)
  }
  roofMesh.instanceMatrix.needsUpdate = true

  return {
    mesh,
    windowMesh,
    roofMesh,
    plotMesh,
    blockCount: blocks.length,
    applyPalette(palette: Palette): void {
      for (let i = 0; i < blocks.length; i += 1) {
        const b = blocks[i]
        // Warm plaster walls: the palette colour tinted toward its own tone.
        color.copy(palette.building).lerp(PLASTER_COLORS[b.tone], 0.85)
        const t = (b.shade - 0.5) * 0.3
        if (t > 0) color.lerp(white, t)
        else color.lerp(black, -t)
        mesh.setColorAt(i, color)
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      for (let i = 0; i < roofed.length; i += 1) {
        const b = roofed[i]
        color.copy(palette.roof)
        const t = (b.shade - 0.5) * 0.24
        if (t > 0) color.lerp(white, t)
        else color.lerp(black, -t)
        roofMesh.setColorAt(i, color)
      }
      if (roofMesh.instanceColor) roofMesh.instanceColor.needsUpdate = true
      // Windows give every facade texture in daylight and glow warm at night.
      windowMat.color.copy(dayGlass).lerp(nightWarm, palette.nightFactor)
      windowMat.opacity = 0.5 + 0.5 * palette.nightFactor
      windowMesh.visible = true
    },
    dispose(): void {
      geom.dispose()
      mat.dispose()
      mesh.dispose()
      windowMat.dispose()
      windowMesh.dispose()
      roofGeom.dispose()
      roofMat.dispose()
      roofMesh.dispose()
      plotGeom.dispose()
      plotMat.dispose()
      plotMesh.dispose()
    },
  }
}