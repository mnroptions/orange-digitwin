/**
 * Trains as instanced geometry: a line-coloured body split into three
 * cars, window strips that glow at night, and headlights. All instances
 * are updated in place. World coordinates follow the map: X = map X,
 * Z = map Y, Y = height.
 */
import * as THREE from 'three'
import { getLines, positionAt, type Train } from '@twin/shared'
import { DECK_TOP } from './lines'
import { glowPoints, type GlowCloud } from './glow'

export const MAX_TRAINS = 40
export const CARS_PER_TRAIN = 3
// Oversized (stylised scale) so a train reads as a vehicle at the default
// camera distance, matching the wider, raised deck. White cars carry a
// stripe in the line colour, so the colour reads even at a distance.
const CAR_L = 7.4
const CAR_GAP = 0.7
const TRAIN_L = CARS_PER_TRAIN * CAR_L + (CARS_PER_TRAIN - 1) * CAR_GAP
const TRAIN_H = 6.2
const TRAIN_D = 5.4
const EPS = 0.02

const up = new THREE.Vector3(0, 1, 0)
const matrix = new THREE.Matrix4()
const quat = new THREE.Quaternion()
const pos = new THREE.Vector3()
const scale = new THREE.Vector3(1, 1, 1)
const color = new THREE.Color()
const lineColors = new Map<string, THREE.Color>()

/** Yaw (radians around +Y) so the box length points along travel. */
export function trainYaw(train: Train): number {
  const back = positionAt(train.line, train.km - EPS)
  const ahead = positionAt(train.line, train.km + EPS)
  const from = train.direction === 'up' ? back : ahead
  const to = train.direction === 'up' ? ahead : back
  const dx = to.x - from.x
  const dz = to.y - from.y
  if (dx === 0 && dz === 0) return 0
  return Math.atan2(-dz, dx)
}

/** Center km of car j (0 = front car), measured along the travel direction. */
function carKm(train: Train, j: number): number {
  const dirSign = train.direction === 'up' ? 1 : -1
  return train.km + dirSign * (TRAIN_L / 2 - CAR_L / 2 - j * (CAR_L + CAR_GAP))
}

export interface TrainLayer {
  mesh: THREE.InstancedMesh
  /** The line-coloured stripe band that wraps every car. */
  stripeMesh: THREE.InstancedMesh
  /** Train index for an instance id of `mesh` (one instance per car). */
  trainAt(instanceId: number): number
  update(trains: Train[], nightFactor?: number): number
  dispose(): void
}

export function buildTrainLayer(): TrainLayer {
  const geom = new THREE.BoxGeometry(TRAIN_L / CARS_PER_TRAIN, TRAIN_H, TRAIN_D)
  // Faint emissive keeps the white cars readable against the dark night ground.
  const mat = new THREE.MeshLambertMaterial({ color: '#f6f1e6', emissive: '#ffffff', emissiveIntensity: 0.25 })
  const mesh = new THREE.InstancedMesh(geom, mat, MAX_TRAINS * CARS_PER_TRAIN)
  mesh.name = 'trains'
  mesh.frustumCulled = false
  mesh.count = 0

  // The stripe: a thin band in the line colour wrapping each white car.
  const stripeGeom = new THREE.BoxGeometry(1, 1, 1)
  const stripeMat = new THREE.MeshLambertMaterial({ color: '#ffffff' })
  const stripeMesh = new THREE.InstancedMesh(stripeGeom, stripeMat, MAX_TRAINS * CARS_PER_TRAIN)
  stripeMesh.name = 'train-stripes'
  stripeMesh.frustumCulled = false
  stripeMesh.count = 0

  // Window strips: dark glass by day, warm glow at night.
  const windowGeom = new THREE.BoxGeometry((TRAIN_L / CARS_PER_TRAIN) * 0.72, 1.5, TRAIN_D + 0.12)
  const windowMat = new THREE.MeshLambertMaterial({ color: '#39445a', emissive: '#ffd9a0', emissiveIntensity: 0.15 })
  const windowMesh = new THREE.InstancedMesh(windowGeom, windowMat, MAX_TRAINS * CARS_PER_TRAIN)
  windowMesh.name = 'train-windows'
  windowMesh.frustumCulled = false
  windowMesh.count = 0

  // Headlights: two glows at the front of each train, night only.
  const headlightPositions = new Float32Array(MAX_TRAINS * 2 * 3)
  const headlightCloud: GlowCloud = glowPoints('headlights', headlightPositions, '#fff2cf', 6, 0)
  const headlightGeom = headlightCloud.points.geometry
  headlightGeom.setDrawRange(0, 0)

  // A soft halo around each train at night, so glowing bodies read from far away.
  const haloPositions = new Float32Array(MAX_TRAINS * 3)
  const haloCloud: GlowCloud = glowPoints('train-glow', haloPositions, '#ffe6bd', 28, 0)
  const haloGeom = haloCloud.points.geometry
  haloGeom.setDrawRange(0, 0)

  for (const line of getLines()) {
    lineColors.set(line.id, new THREE.Color(line.color))
  }

  return {
    mesh,
    stripeMesh,
    trainAt(instanceId: number): number {
      return Math.floor(instanceId / CARS_PER_TRAIN)
    },
    update(trains: Train[], nightFactor = 0): number {
      const n = Math.min(trains.length, MAX_TRAINS)
      mesh.count = n * CARS_PER_TRAIN
      windowMesh.count = n * CARS_PER_TRAIN
      stripeMesh.count = n * CARS_PER_TRAIN
      windowMat.emissiveIntensity = 0.15 + nightFactor * 0.9
      // The body keeps its day emissive so the white cars never sink into
      // the night ground; halo, headlights and window strips carry the glow.
      mat.emissiveIntensity = 0.25
      let headlights = 0
      let halos = 0
      const lightsOn = nightFactor > 0.02
      for (let i = 0; i < n; i += 1) {
        const t = trains[i]
        quat.setFromAxisAngle(up, trainYaw(t))
        const c = lineColors.get(t.line)
        const dirSign = t.direction === 'up' ? 1 : -1
        for (let j = 0; j < CARS_PER_TRAIN; j += 1) {
          const idx = i * CARS_PER_TRAIN + j
          const center = positionAt(t.line, carKm(t, j))
          scale.set(1, 1, 1)
          pos.set(center.x, DECK_TOP + TRAIN_H / 2 + 0.2, center.y)
          matrix.compose(pos, quat, scale)
          mesh.setMatrixAt(idx, matrix)
          if (c) mesh.setColorAt(idx, c)
          // The stripe wraps the lower part of each car in the line colour.
          scale.set((CAR_L / CARS_PER_TRAIN) * 1.06, 1.5, TRAIN_D + 0.24)
          pos.set(center.x, DECK_TOP + 1.7, center.y)
          matrix.compose(pos, quat, scale)
          stripeMesh.setMatrixAt(idx, matrix)
          if (c) stripeMesh.setColorAt(idx, c)
          // Window strip above the stripe, near the roof line.
          scale.set(1, 1, 1)
          pos.set(center.x, DECK_TOP + TRAIN_H * 0.72, center.y)
          matrix.compose(pos, quat, scale)
          windowMesh.setMatrixAt(idx, matrix)
        }
        if (lightsOn) {
          const front = positionAt(t.line, t.km + dirSign * (TRAIN_L / 2 - 0.4))
          const back = positionAt(t.line, t.km - dirSign * 0.4)
          let dx = front.x - back.x
          let dz = front.y - back.y
          const len = Math.hypot(dx, dz) || 1
          dx /= len
          dz /= len
          for (const side of [-1, 1]) {
            const k = i * 6 + (side === -1 ? 0 : 3)
            headlightPositions[k] = front.x - dz * side * 1.3
            headlightPositions[k + 1] = DECK_TOP + 3.0
            headlightPositions[k + 2] = front.y + dx * side * 1.3
            headlights += 1
          }
          const center = positionAt(t.line, t.km)
          haloPositions[halos * 3] = center.x
          haloPositions[halos * 3 + 1] = DECK_TOP + 3.4
          haloPositions[halos * 3 + 2] = center.y
          halos += 1
        }
      }
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      if (stripeMesh.instanceColor) stripeMesh.instanceColor.needsUpdate = true
      stripeMesh.instanceMatrix.needsUpdate = true
      windowMesh.instanceMatrix.needsUpdate = true
      headlightCloud.setOpacity(lightsOn ? Math.min(1, nightFactor * 1.2) : 0)
      headlightGeom.setDrawRange(0, headlights)
      if (headlights > 0) {
        ;(headlightGeom.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true
      }
      haloCloud.setOpacity(lightsOn ? nightFactor * 0.5 : 0)
      haloGeom.setDrawRange(0, halos)
      if (halos > 0) {
        ;(haloGeom.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true
      }
      return n
    },
    dispose(): void {
      geom.dispose()
      mat.dispose()
      mesh.dispose()
      stripeGeom.dispose()
      stripeMat.dispose()
      stripeMesh.dispose()
      windowGeom.dispose()
      windowMat.dispose()
      windowMesh.dispose()
      headlightCloud.dispose()
      haloCloud.dispose()
    },
  }
}