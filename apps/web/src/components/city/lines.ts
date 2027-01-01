/**
 * The two metro lines: viaduct decks in the line colours, instanced
 * pillars that skip water, and instanced station platforms.
 */
import * as THREE from 'three'
import { mapData, getLines, getStations } from '@twin/shared'
import { deckGeometry, type RibbonSpec } from './geometry'
import { parsePath, pointInPolygon, distanceToPolyline, sampleAlong } from './path'
import { glowPoints, type GlowCloud } from './glow'
import type { Palette } from './scene'

// Raised and widened (stylised scale) so the viaducts read clearly between
// the houses at the default camera distance, with the line colour on top.
export const DECK_TOP = 26
export const DECK_BOTTOM = 22.5
const DECK_WIDTH = 9.5
const PILLAR_STEP = 30
const PLATFORM_W = 20
const PLATFORM_H = 2.2
const PLATFORM_D = 11

export interface LinesLayer {
  group: THREE.Group
  stationMesh: THREE.InstancedMesh
  stationIds: string[]
  applyPalette(palette: Palette): void
  dispose(): void
}

const matrix = new THREE.Matrix4()
const quat = new THREE.Quaternion()
const pos = new THREE.Vector3()
const unit = new THREE.Vector3(1, 1, 1)

export function buildLines(): LinesLayer {
  const group = new THREE.Group()
  group.name = 'lines'

  const lakePolys = mapData.water
    .filter(w => w.kind === 'lake')
    .flatMap(w => parsePath(w.d))
    .filter(p => p.closed && p.points.length >= 3)
  const riverPaths = mapData.water
    .filter(w => w.kind === 'river')
    .flatMap(w => parsePath(w.d))

  const deckMats: THREE.MeshLambertMaterial[] = []
  for (const line of getLines()) {
    const specs: RibbonSpec[] = [{ points: line.points.map(p => [p[0], p[1]]), width: DECK_WIDTH, closed: false }]
    const geom = deckGeometry(specs, DECK_TOP, DECK_BOTTOM)
    // Slight emissive so the line colour stays readable at night.
    const mat = new THREE.MeshLambertMaterial({
      color: line.color,
      side: THREE.DoubleSide,
      emissive: line.color,
      emissiveIntensity: 0.22,
    })
    const mesh = new THREE.Mesh(geom, mat)
    mesh.name = `deck-${line.id}`
    group.add(mesh)
    deckMats.push(mat)
  }

  // Pillars along both lines, skipping water.
  const pillarPositions: [number, number][] = []
  for (const line of getLines()) {
    const points = line.points.map(p => [p[0], p[1]] as [number, number])
    for (const spot of sampleAlong(points, PILLAR_STEP, false)) {
      const inLake = lakePolys.some(poly => pointInPolygon(spot.x, spot.y, poly.points))
      const nearRiver = riverPaths.some(r => distanceToPolyline(spot.x, spot.y, r.points, r.closed) < 5)
      if (inLake || nearRiver) continue
      pillarPositions.push([spot.x, spot.y])
    }
  }
  const pillarGeom = new THREE.BoxGeometry(3, DECK_BOTTOM, 3)
  const pillarMat = new THREE.MeshLambertMaterial({ color: '#b6c1d0' })
  const pillars = new THREE.InstancedMesh(pillarGeom, pillarMat, pillarPositions.length)
  pillars.name = 'pillars'
  for (let i = 0; i < pillarPositions.length; i += 1) {
    pos.set(pillarPositions[i][0], DECK_BOTTOM / 2, pillarPositions[i][1])
    matrix.compose(pos, quat, unit)
    pillars.setMatrixAt(i, matrix)
  }
  pillars.instanceMatrix.needsUpdate = true
  group.add(pillars)

  // Station platforms.
  const stations = getStations()
  const stationIds = stations.map(s => s.id)
  const platformGeom = new THREE.BoxGeometry(PLATFORM_W, PLATFORM_H, PLATFORM_D)
  const platformMat = new THREE.MeshLambertMaterial({ color: '#cbd4e0' })
  const platformMesh = new THREE.InstancedMesh(platformGeom, platformMat, stations.length)
  platformMesh.name = 'platforms'
  for (let i = 0; i < stations.length; i += 1) {
    const s = stations[i]
    pos.set(s.x, DECK_TOP - 0.4 - PLATFORM_H / 2, s.y)
    matrix.compose(pos, quat, unit)
    platformMesh.setMatrixAt(i, matrix)
  }
  platformMesh.instanceMatrix.needsUpdate = true
  group.add(platformMesh)

  // Lamps: warm glows at every station and along each deck, visible at night.
  const lampPositions: number[] = []
  for (const s of stations) {
    lampPositions.push(s.x, DECK_TOP + 2.4, s.y)
  }
  let lampIndex = 0
  for (const line of getLines()) {
    const points = line.points.map(p => [p[0], p[1]] as [number, number])
    for (const spot of sampleAlong(points, PILLAR_STEP, false)) {
      const side = lampIndex % 2 === 0 ? 1 : -1
      lampIndex += 1
      const len = Math.hypot(spot.dx, spot.dy) || 1
      lampPositions.push(spot.x + (-spot.dy / len) * side * 3.6, DECK_TOP + 1.8, spot.y + (spot.dx / len) * side * 3.6)
    }
  }
  const deckLamps: GlowCloud = glowPoints('deck-lamps', lampPositions, '#ffe9b8', 7, 0)
  group.add(deckLamps.points)

  return {
    group,
    stationMesh: platformMesh,
    stationIds,
    applyPalette(palette: Palette): void {
      for (const m of deckMats) m.emissiveIntensity = 0.22 + palette.nightFactor * 0.7
      pillarMat.color.copy(palette.pillar)
      platformMat.color.copy(palette.platform)
      deckLamps.setOpacity(palette.nightFactor * 0.9)
    },
    dispose(): void {
      for (const obj of [...group.children]) {
        if (!(obj instanceof THREE.Mesh) && !(obj instanceof THREE.Points)) continue
        obj.geometry.dispose()
        const mat = obj.material as THREE.Material
        // The deck materials are disposed twice (also via deckMats) — harmless.
        if (!deckMats.includes(mat as THREE.MeshLambertMaterial)) mat.dispose()
        if (obj instanceof THREE.InstancedMesh) obj.dispose()
      }
      for (const m of deckMats) m.dispose()
      group.clear()
    },
  }
}