/**
 * Terrain: ground plane, dashed city border, merged road ribbons, merged
 * water (lakes as shapes, rivers as ribbons), green parks around the lakes,
 * street lights along the roads and night reflections on the water.
 *
 * World coordinates follow the map: X = map X, Z = map Y, Y = height.
 */
import * as THREE from 'three'
import { mapData } from '@twin/shared'
import { parsePath, pointInPolygon, sampleAlong } from './path'
import { mergeGeometries, ribbonGeometry, type RibbonSpec } from './geometry'
import { glowPoints, type GlowCloud } from './glow'
import type { KeepOutCircle } from './blocks'
import type { Palette } from './scene'

// Wide enough to read as streets at the default zoom, not hairlines.
const ROAD_WIDTH: Record<string, number> = { major: 5, primary: 3.4, secondary: 2 }
const RIVER_WIDTH = 5
const LAMP_COLOR = '#ffd9a0'
const REFLECTION_COLOR = '#9fc3ff'
const GLINT_COLOR = '#cfe6ff'

/** Named green spaces inside the city: each keeps its blocks away. */
const CITY_PARKS = [
  { x: 496.4, z: 527.5, r: 58 }, // Zero Mile Freedom Park
  { x: 547.5, z: 501.6, r: 44 }, // Nagpur Railway Station plaza park
]

/** Keep-out circles for the city parks, so no block is generated inside them. */
export function cityParkKeepOuts(): KeepOutCircle[] {
  return CITY_PARKS.map(p => ({ x: p.x, z: p.z, r: p.r }))
}

export interface TerrainLayer {
  group: THREE.Group
  /** `elapsedMs` (when given) drifts the lake glints so the water moves. */
  applyPalette(palette: Palette, elapsedMs?: number): void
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

export function buildTerrain(options?: { lightStep?: number; roadScale?: number }): TerrainLayer {
  const group = new THREE.Group()
  group.name = 'terrain'
  const lightStep = options?.lightStep ?? 26
  // Phones keep the street grid but at a smaller scale: wide ribbons cost
  // real frame time on a software rasteriser.
  const roadScale = options?.roadScale ?? 1

  // The ground fades into the horizon haze: per-vertex colours blend the ground
  // colour into the haze colour with radial distance, so it never ends as a
  // flat disc against the sky.
  const groundGeom = new THREE.PlaneGeometry(9000, 9000, 24, 24)
  const groundPos = groundGeom.getAttribute('position')
  const groundRadial = new Float32Array(groundPos.count)
  for (let i = 0; i < groundPos.count; i += 1) {
    groundRadial[i] = Math.hypot(groundPos.getX(i), groundPos.getY(i))
  }
  const groundColors = new Float32Array(groundPos.count * 3)
  groundGeom.setAttribute('color', new THREE.BufferAttribute(groundColors, 3))
  const groundMat = new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true, side: THREE.DoubleSide })
  const ground = new THREE.Mesh(groundGeom, groundMat)
  ground.rotation.x = -Math.PI / 2
  ground.position.set(545, 0, 581)
  group.add(ground)
  let lastGroundKey = ''
  const groundColor = new THREE.Color()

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
    const width = (ROAD_WIDTH[road.class] ?? 1.4) * roadScale
    for (const poly of parsePath(road.d)) {
      if (poly.points.length >= 2) roadSpecs.push({ points: poly.points, width, closed: poly.closed })
    }
  }
  const roadMat = new THREE.MeshLambertMaterial({ color: '#c4cedb', side: THREE.DoubleSide })
  const roadGeom = ribbonGeometry(roadSpecs, 0.25)
  const roadMesh = new THREE.Mesh(roadGeom, roadMat)
  roadMesh.name = 'roads'
  group.add(roadMesh)

  // Lane markings: dashed centre lines on the major and primary streets, so the
  // roads read as streets with lanes instead of flat grey bands.
  const LANE_DASH = 4.2
  const LANE_GAP = 3.0
  const laneSpecs: RibbonSpec[] = []
  for (const road of mapData.roads) {
    if (road.class !== 'major' && road.class !== 'primary') continue
    for (const poly of parsePath(road.d)) {
      if (poly.points.length < 2) continue
      const samples = sampleAlong(poly.points, 1.4, poly.closed)
      let walked = 0
      for (let i = 1; i < samples.length; i += 1) {
        const a = samples[i - 1]
        const b = samples[i]
        const segLen = Math.hypot(b.x - a.x, b.y - a.y)
        const mid = walked + segLen / 2
        walked += segLen
        if (mid % (LANE_DASH + LANE_GAP) < LANE_DASH) {
          laneSpecs.push({ points: [[a.x, a.y], [b.x, b.y]], width: 0.36, closed: false })
        }
      }
    }
  }
  const laneMat = new THREE.MeshLambertMaterial({ color: '#f6f0de', side: THREE.DoubleSide })
  const laneMesh = new THREE.Mesh(ribbonGeometry(laneSpecs, 0.32), laneMat)
  laneMesh.name = 'lane-marks'
  group.add(laneMesh)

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
  // City parks: a cluster of green blobs at each named park.
  const randParks = mulberry32(77231)
  for (const park of CITY_PARKS) {
    const blobs = 4 + Math.floor(randParks() * 3)
    for (let i = 0; i < blobs; i += 1) {
      const angle = randParks() * Math.PI * 2
      const dist = randParks() * park.r * 0.45
      const size = 18 + randParks() * 16
      const blob = new THREE.CircleGeometry(size, 10)
      blob.rotateX(-Math.PI / 2)
      blob.translate(park.x + Math.cos(angle) * dist, 0.14, park.z + Math.sin(angle) * dist)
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
  // Trees inside each city park, a little larger than the lakeside trees.
  for (const park of CITY_PARKS) {
    const trees = 14 + Math.floor(randParks() * 6)
    for (let i = 0; i < trees; i += 1) {
      const angle = randParks() * Math.PI * 2
      const dist = randParks() * park.r * 0.72
      treeSpots.push({ x: park.x + Math.cos(angle) * dist, z: park.z + Math.sin(angle) * dist, scale: 1.1 + randParks() * 0.7, tone: randParks() })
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
    const width = (ROAD_WIDTH[road.class] ?? 1.4) * roadScale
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

  // Moving water: glints that drift slowly across every lake surface, so the
  // water never looks frozen. Points are not counted by the draw-call budget.
  const glintSpots: { x: number; z: number; phase: number }[] = []
  const randGlint = mulberry32(51299)
  for (const perimeter of lakePerimeters) {
    let minX = Infinity
    let maxX = -Infinity
    let minZ = Infinity
    let maxZ = -Infinity
    for (const [x, y] of perimeter) {
      minX = Math.min(minX, x)
      maxX = Math.max(maxX, x)
      minZ = Math.min(minZ, y)
      maxZ = Math.max(maxZ, y)
    }
    let placed = 0
    let tries = 0
    while (placed < 26 && tries < 500) {
      tries += 1
      const gx = minX + randGlint() * (maxX - minX)
      const gz = minZ + randGlint() * (maxZ - minZ)
      if (!pointInPolygon(gx, gz, perimeter)) continue
      glintSpots.push({ x: gx, z: gz, phase: randGlint() * Math.PI * 2 })
      placed += 1
    }
  }
  const glintPositions = new Float32Array(glintSpots.length * 3)
  for (let i = 0; i < glintSpots.length; i += 1) {
    glintPositions[i * 3] = glintSpots[i].x
    glintPositions[i * 3 + 1] = 0.55
    glintPositions[i * 3 + 2] = glintSpots[i].z
  }
  const glints: GlowCloud = glowPoints('lake-glints', glintPositions, GLINT_COLOR, 4, 0)
  group.add(glints.points)

  const laneDay = new THREE.Color('#f6f0de')
  // Warm dim, not near-black, so the street grid still reads at night.
  const laneNight = new THREE.Color('#9b8663')

  return {
    group,
    applyPalette(palette: Palette, elapsedMs?: number): void {
      // Repaint the ground gradient only when the palette colours actually changed.
      const groundKey = `${palette.ground.getHexString()}|${palette.haze.getHexString()}|${palette.sky.getHexString()}`
      if (groundKey !== lastGroundKey) {
        lastGroundKey = groundKey
        // Fade to the same colour the fog uses (sky blended into haze), so the
        // far ground melts into the sky and the edge of the plane never shows.
        const fogColor = palette.sky.clone().lerp(palette.haze, 0.4)
        for (let i = 0; i < groundRadial.length; i += 1) {
          const u = Math.min(1, groundRadial[i] / 2600)
          groundColor.copy(palette.ground).lerp(fogColor, u * u)
          groundColors[i * 3] = groundColor.r
          groundColors[i * 3 + 1] = groundColor.g
          groundColors[i * 3 + 2] = groundColor.b
        }
        ;(groundGeom.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true
      }
      borderMat.color.copy(palette.border)
      roadMat.color.copy(palette.road)
      laneMat.color.copy(laneDay).lerp(laneNight, palette.nightFactor)
      waterMat.color.copy(palette.water)
      parkMat.color.copy(palette.park)
      for (let i = 0; i < treeSpots.length; i += 1) {
        treeColor.copy(palette.park).lerp(deepGreen, 0.15 + treeSpots[i].tone * 0.4)
        canopyMesh.setColorAt(i, treeColor)
      }
      if (canopyMesh.instanceColor) canopyMesh.instanceColor.needsUpdate = true
      streetLights.setOpacity(palette.nightFactor * 0.8)
      reflections.setOpacity(palette.nightFactor * 0.5)
      // Drift the lake glints slowly; brighter by day, faint at night.
      if (elapsedMs !== undefined && glintSpots.length > 0) {
        const attr = glints.points.geometry.getAttribute('position') as THREE.BufferAttribute
        const t = elapsedMs * 0.001
        for (let i = 0; i < glintSpots.length; i += 1) {
          const g = glintSpots[i]
          attr.setXYZ(i, g.x + Math.sin(t * 0.4 + g.phase) * 2.4, 0.55, g.z + Math.cos(t * 0.32 + g.phase * 1.6) * 2.4)
        }
        attr.needsUpdate = true
      }
      glints.setOpacity(0.12 + 0.26 * (1 - palette.nightFactor))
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