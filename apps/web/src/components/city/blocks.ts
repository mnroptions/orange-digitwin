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

/** Warm plaster walls: sand, cream, peach and clay in many tones. */
const PLASTER = ['#e8d8be', '#dfc9ac', '#eddcc6', '#d9c0a6', '#e4ceb2', '#d6c2ae', '#f0e1cb', '#e1ccb7']
const PLASTER_COLORS = PLASTER.map(c => new THREE.Color(c))

export function generateBlocks(seed = 20261230, options?: GenerateOptions): Block[] {
  const rand = mulberry32(seed)
  const cityPolys = parsePath(mapData.city).filter(p => p.points.length >= 3)
  const waterPolys = mapData.water.flatMap(w => parsePath(w.d)).filter(p => p.closed && p.points.length >= 3)
  const rivers = mapData.water.filter(w => w.kind === 'river').flatMap(w => parsePath(w.d))
  const trackPoints: [number, number][] = getLines().flatMap(l => l.points.map(p => [p[0], p[1]]))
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
      if (trackPoints.some(p => Math.hypot(p[0] - x, p[1] - z) < 13)) continue
      if (stationPoints.some(p => Math.hypot(p[0] - x, p[1] - z) < 10)) continue
      if (keepOut.some(c => Math.hypot(c.x - x, c.z - z) < c.r)) continue
      if (blocks.some(b => Math.hypot(b.x - x, b.z - z) < 26)) continue
      const dist = Math.hypot(x - CENTER_X, z - CENTER_Z)
      const centrality = Math.max(0, 1 - dist / 700)
      const h = Math.min(34, 5 + rand() * 9 + centrality * (10 + rand() * 16))
      blocks.push({
        x,
        z,
        w: 8 + rand() * 9,
        h,
        d: 8 + rand() * 9,
        shade: rand(),
        tone: Math.floor(rand() * PLASTER_COLORS.length),
        roofH: rand() < 0.55 ? 2.5 + rand() * 3.5 : 0,
      })
    }
  }
  // A denser second pass around the city centre, so Sitabuldi reads as downtown.
  const denseStep = 30
  const denseRadius = 320
  for (let gx = CENTER_X - denseRadius; gx <= CENTER_X + denseRadius; gx += denseStep) {
    for (let gz = CENTER_Z - denseRadius; gz <= CENTER_Z + denseRadius; gz += denseStep) {
      const x = gx + (rand() - 0.5) * 18
      const z = gz + (rand() - 0.5) * 18
      if (!cityPolys.some(poly => pointInPolygon(x, z, poly.points))) continue
      if (waterPolys.some(poly => pointInPolygon(x, z, poly.points))) continue
      if (rivers.some(r => distanceToPolyline(x, z, r.points, r.closed) < 7)) continue
      if (trackPoints.some(p => Math.hypot(p[0] - x, p[1] - z) < 13)) continue
      if (stationPoints.some(p => Math.hypot(p[0] - x, p[1] - z) < 10)) continue
      if (keepOut.some(c => Math.hypot(c.x - x, c.z - z) < c.r)) continue
      if (blocks.some(b => Math.hypot(b.x - x, b.z - z) < 26)) continue
      const dist = Math.hypot(x - CENTER_X, z - CENTER_Z)
      const centrality = Math.max(0, 1 - dist / 700)
      const h = Math.min(34, 6 + rand() * 8 + centrality * (12 + rand() * 16))
      blocks.push({
        x,
        z,
        w: 7 + rand() * 7,
        h,
        d: 7 + rand() * 7,
        shade: rand(),
        tone: Math.floor(rand() * PLASTER_COLORS.length),
        roofH: rand() < 0.6 ? 2.5 + rand() * 4 : 0,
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

export function buildBlocks(options?: { windowsPerBlock?: number; keepOut?: KeepOutCircle[]; step?: number }): BlocksLayer {
  const blocks = generateBlocks(20261230, { keepOut: options?.keepOut, step: options?.step })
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
    blockCount: blocks.length,
    applyPalette(palette: Palette): void {
      for (let i = 0; i < blocks.length; i += 1) {
        const b = blocks[i]
        // Warm plaster walls: the palette colour tinted toward its own tone.
        color.copy(palette.building).lerp(PLASTER_COLORS[b.tone], 0.75)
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
    },
  }
}