/**
 * Terrain: ground plane, dashed city border, merged road ribbons, merged
 * water (lakes as shapes, rivers as ribbons), green parks around the lakes,
 * street lights along the roads and night reflections on the water.
 *
 * World coordinates follow the map: X = map X, Z = map Y, Y = height.
 */
import * as THREE from 'three'
import { mapData } from '@twin/shared'
import { parsePath, sampleAlong } from './path'
import { mergeGeometries, ribbonGeometry, type RibbonSpec } from './geometry'
import { glowPoints, type GlowCloud } from './glow'
import type { Palette } from './scene'

const ROAD_WIDTH: Record<string, number> = { major: 3.2, primary: 2.2, secondary: 1.4 }
const RIVER_WIDTH = 5
const LAMP_COLOR = '#ffd9a0'
const REFLECTION_COLOR = '#9fc3ff'

export interface TerrainLayer {
  group: THREE.Group
  applyPalette(palette: Palette): void
  dispose(): void
}

/** Deterministic PRNG so parks and lights are the same every run. */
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

export function buildTerrain(options?: { lightStep?: number }): TerrainLayer {
  const group = new THREE.Group()
  group.name = 'terrain'
  const lightStep = options?.lightStep ?? 26

  const groundMat = new THREE.MeshLambertMaterial({ color: '#e9edf4', side: THREE.DoubleSide })
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), groundMat)
  ground.rotation.x = -Math.PI / 2
  ground.position.set(545, 0, 581)
  group.add(ground)

  // Dashed city border.
  const borderPoints: number[] = []
  for (const poly of parsePath(mapData.city)) {
    if (poly.points.length < 2) continue
    const limit = poly.closed ? poly.points.length : poly.points.length - 1
    for (let i = 0; i < limit; i += 1) {
      const p0 = poly.points[i]
      const p1 = poly.points[(i + 1) % poly.points.length]
      borderPoints.push(p0[0], 0.6, p0[1], p1[0], 0.6, p1[1])
    }
  }
  const borderGeom = new THREE.BufferGeometry()
  borderGeom.setAttribute('position', new THREE.Float32BufferAttribute(borderPoints, 3))
  const borderMat = new THREE.LineDashedMaterial({ color: '#97a6bb', dashSize: 16, gapSize: 10 })
  const border = new THREE.LineSegments(borderGeom, borderMat)
  border.computeLineDistances()
  group.add(border)

  // Roads, one merged geometry.
  const roadSpecs: RibbonSpec[] = []
  for (const road of mapData.roads) {
    const width = ROAD_WIDTH[road.class] ?? 1.4
    for (const poly of parsePath(road.d)) {
      if (poly.points.length >= 2) roadSpecs.push({ points: poly.points, width, closed: poly.closed })
    }
  }
  const roadMat = new THREE.MeshLambertMaterial({ color: '#c4cedb', side: THREE.DoubleSide })
  const roadGeom = ribbonGeometry(roadSpecs, 0.25)
  const roadMesh = new THREE.Mesh(roadGeom, roadMat)
  roadMesh.name = 'roads'
  group.add(roadMesh)

  // Water: lakes as filled shapes, rivers as ribbons, one merged mesh.
  const waterGeoms: THREE.BufferGeometry[] = []
  const lakePerimeters: [number, number][][] = []
  for (const body of mapData.water) {
    for (const poly of parsePath(body.d)) {
      if (poly.points.length < 2) continue
      if (poly.closed && poly.points.length >= 3) {
        lakePerimeters.push(poly.points)
        const shape = new THREE.Shape(poly.points.map(([x, y]) => new THREE.Vector2(x, y)))
        const geom = new THREE.ShapeGeometry(shape)
        geom.rotateX(-Math.PI / 2) // map (x, y) -> world (x, 0, -y)
        geom.scale(1, 1, -1) // flip so world Z = map Y
        // Lift above the ground plane, otherwise the lake z-fights with it.
        geom.translate(0, 0.25, 0)
        waterGeoms.push(geom)
      } else {
        waterGeoms.push(ribbonGeometry([{ points: poly.points, width: RIVER_WIDTH, closed: poly.closed }], 0.25))
      }
    }
  }
  const mergedWater = waterGeoms.length > 0 ? mergeGeometries(waterGeoms) : new THREE.BufferGeometry()
  for (const g of waterGeoms) g.dispose()
  const waterMat = new THREE.MeshPhongMaterial({
    color: '#a9c9e8',
    side: THREE.DoubleSide,
    shininess: 90,
    specular: '#cfe4ff',
  })
  const waterMesh = new THREE.Mesh(mergedWater, waterMat)
  waterMesh.name = 'water'
  group.add(waterMesh)

  // Parks: green blobs ringing each lake, merged into one mesh.
  const parkGeoms: THREE.BufferGeometry[] = []
  const rand = mulberry32(20260412)
  for (const perimeter of lakePerimeters) {
    let cx = 0
    let cy = 0
    for (const [x, y] of perimeter) {
      cx += x
      cy += y
    }
    cx /= perimeter.length
    cy /= perimeter.length
    const blobs = 7 + Math.floor(rand() * 4)
    for (let i = 0; i < blobs; i += 1) {
      const angle = (i / blobs) * Math.PI * 2 + rand() * 0.6
      const dist = 52 + rand() * 34
      const size = 16 + rand() * 22
      const blob = new THREE.CircleGeometry(size, 10)
      blob.rotateX(-Math.PI / 2)
      blob.translate(cx + Math.cos(angle) * dist, 0.12, cy + Math.sin(angle) * dist)
      parkGeoms.push(blob)
    }
  }
  const parkMat = new THREE.MeshLambertMaterial({ color: '#8ab873', side: THREE.DoubleSide })
  const parkMesh = new THREE.Mesh(mergeGeometries(parkGeoms), parkMat)
  parkMesh.name = 'parks'
  group.add(parkMesh)

  // Trees: rings around each lake and along both river banks.
  const treeSpots: { x: number; z: number; scale: number; tone: number }[] = []
  const randTrees = mulberry32(44771)
  for (const perimeter of lakePerimeters) {
    let cx = 0
    let cy = 0
    for (const [x, y] of perimeter) {
      cx += x
      cy += y
    }
    cx /= perimeter.length
    cy /= perimeter.length
    const trees = 10 + Math.floor(randTrees() * 6)
    for (let i = 0; i < trees; i += 1) {
      const angle = (i / trees) * Math.PI * 2 + randTrees() * 0.5
      const dist = 60 + randTrees() * 42
      treeSpots.push({ x: cx + Math.cos(angle) * dist, z: cy + Math.sin(angle) * dist, scale: 0.8 + randTrees() * 0.6, tone: randTrees() })
    }
  }
  for (const body of mapData.water) {
    if (body.kind !== 'river') continue
    for (const poly of parsePath(body.d)) {
      if (poly.points.length < 2) continue
      for (const s of sampleAlong(poly.points, 40, poly.closed)) {
        if (randTrees() < 0.4) continue
        const side = randTrees() < 0.5 ? 1 : -1
        const len = Math.hypot(s.dx, s.dy) || 1
        treeSpots.push({
          x: s.x + (-s.dy / len) * side * (RIVER_WIDTH / 2 + 4),
          z: s.y + (s.dx / len) * side * (RIVER_WIDTH / 2 + 4),
          scale: 0.7 + randTrees() * 0.5,
          tone: randTrees(),
        })
      }
    }
  }
  const trunkMesh = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.35, 0.55, 3, 6),
    new THREE.MeshLambertMaterial({ color: '#6b4a36' }),
    treeSpots.length,
  )
  trunkMesh.name = 'tree-trunks'
  trunkMesh.castShadow = true
  const canopyMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(2.6, 0), new THREE.MeshLambertMaterial({ color: '#ffffff' }), treeSpots.length)
  canopyMesh.name = 'tree-canopies'
  canopyMesh.castShadow = true
  const treeMatrix = new THREE.Matrix4()
  const treeQuat = new THREE.Quaternion()
  const treePos = new THREE.Vector3()
  const treeScale = new THREE.Vector3()
  for (let i = 0; i < treeSpots.length; i += 1) {
    const t = treeSpots[i]
    treePos.set(t.x, 1.5 * t.scale, t.z)
    treeScale.set(t.scale, t.scale, t.scale)
    treeMatrix.compose(treePos, treeQuat, treeScale)
    trunkMesh.setMatrixAt(i, treeMatrix)
    treePos.set(t.x, 4.4 * t.scale, t.z)
    treeMatrix.compose(treePos, treeQuat, treeScale)
    canopyMesh.setMatrixAt(i, treeMatrix)
  }
  group.add(trunkMesh, canopyMesh)
  const deepGreen = new THREE.Color('#2f5a3a')
  const treeColor = new THREE.Color()

  // Street lights along the major and primary roads, both sides of the road.
  const lampPositions: number[] = []
  let lampIndex = 0
  mapData.roads.forEach((road, roadIdx) => {
    if (road.class === 'secondary' && roadIdx % 2 !== 0) return
    const width = ROAD_WIDTH[road.class] ?? 1.4
    for (const poly of parsePath(road.d)) {
      if (poly.points.length < 2) continue
      const samples = sampleAlong(poly.points, lightStep, poly.closed)
      for (const s of samples) {
        // Alternate sides so the light pool is not doubled everywhere.
        const side = lampIndex % 2 === 0 ? 1 : -1
        lampIndex += 1
        lampPositions.push(s.x - s.dy * side * (width / 2 + 0.6), 2.6, s.y + s.dx * side * (width / 2 + 0.6))
      }
    }
  })
  const streetLights: GlowCloud = glowPoints('streetlights', lampPositions, LAMP_COLOR, 6, 0)
  group.add(streetLights.points)

  // Night reflections: soft glows on every lake surface.
  const reflectionPositions: number[] = []
  const rand2 = mulberry32(86421)
  for (const perimeter of lakePerimeters) {
    const samples = sampleAlong(perimeter, 13, true)
    for (const s of samples) {
      reflectionPositions.push(s.x + (rand2() - 0.5) * 6, 0.55 + rand2() * 0.15, s.y + (rand2() - 0.5) * 6)
    }
  }
  const reflections: GlowCloud = glowPoints('reflections', reflectionPositions, REFLECTION_COLOR, 9, 0)
  group.add(reflections.points)

  return {
    group,
    applyPalette(palette: Palette): void {
      groundMat.color.copy(palette.ground)
      borderMat.color.copy(palette.border)
      roadMat.color.copy(palette.road)
      waterMat.color.copy(palette.water)
      parkMat.color.copy(palette.park)
      for (let i = 0; i < treeSpots.length; i += 1) {
        treeColor.copy(palette.park).lerp(deepGreen, 0.15 + treeSpots[i].tone * 0.4)
        canopyMesh.setColorAt(i, treeColor)
      }
      if (canopyMesh.instanceColor) canopyMesh.instanceColor.needsUpdate = true
      streetLights.setOpacity(palette.nightFactor * 0.55)
      reflections.setOpacity(palette.nightFactor * 0.5)
    },
    dispose(): void {
      for (const child of [...group.children]) {
        const mesh = child as THREE.Mesh
        if (mesh instanceof THREE.InstancedMesh) mesh.dispose()
        if (mesh.geometry) mesh.geometry.dispose()
        const mat = mesh.material as THREE.Material | THREE.Material[]
        if (Array.isArray(mat)) for (const m of mat) m.dispose()
        else mat.dispose()
      }
      group.clear()
    },
  }
}