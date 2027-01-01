/**
 * Simple recognisable landmarks: the Zero Mile Stone, Deekshabhoomi,
 * the Futala lake pier and the airport. Each is a small cluster of
 * primitive shapes near its real-world location on the map.
 */
import * as THREE from 'three'
import { mergeGeometries } from './geometry'
import type { Palette } from './scene'
import type { KeepOutCircle } from './blocks'

export interface LandmarksLayer {
  group: THREE.Group
  applyPalette(palette: Palette): void
  dispose(): void
}

/** Circles where the generated blocks must not be placed. */
export function landmarkKeepOuts(): KeepOutCircle[] {
  return [
    { x: 475, z: 508, r: 26 }, // Zero Mile Stone plaza
    { x: 460, z: 710, r: 38 }, // Deekshabhoomi complex
    { x: 300, z: 484, r: 34 }, // Futala lake shore and pier
    { x: 330, z: 860, r: 58 }, // Airport runway and terminal
  ]
}

const matrix = new THREE.Matrix4()
const quat = new THREE.Quaternion()
const pos = new THREE.Vector3()
const unit = new THREE.Vector3(1, 1, 1)
const euler = new THREE.Euler()
const SAND = new THREE.Color('#d9c4a3')

function placed(geom: THREE.BufferGeometry, x: number, y: number, z: number, rotY = 0, rotZ = 0): THREE.BufferGeometry {
  const g = geom.index ? geom.toNonIndexed() : geom
  if (g !== geom) geom.dispose()
  euler.set(0, rotY, rotZ)
  quat.setFromEuler(euler)
  pos.set(x, y, z)
  matrix.compose(pos, quat, unit)
  g.applyMatrix4(matrix)
  return g
}

export function buildLandmarks(): LandmarksLayer {
  const group = new THREE.Group()
  group.name = 'landmarks'

  // Zero Mile Stone: plaza disc, tapered obelisk and a small capstone.
  const plaza = new THREE.CylinderGeometry(9, 9, 0.6, 24)
  const obelisk = new THREE.CylinderGeometry(0.9, 1.6, 16, 4)
  const cap = new THREE.ConeGeometry(1.0, 2.2, 4)
  const zeroMileGeoms = [
    placed(plaza, 475, 0.3, 508),
    placed(obelisk, 475, 8.6, 508, Math.PI / 4),
    placed(cap, 475, 17.7, 508, Math.PI / 4),
  ]

  // Deekshabhoomi: round base, big dome and the spire on top.
  const base = new THREE.CylinderGeometry(16, 17, 2.4, 24)
  const dome = new THREE.SphereGeometry(9, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2)
  const spire = new THREE.ConeGeometry(2.2, 9, 12)
  const deekshabhoomiGeoms = [
    placed(base, 460, 1.2, 710),
    placed(dome, 460, 2.4, 710),
    placed(spire, 460, 17, 710),
  ]

  // Futala lake: a wooden pier reaching into the water and a ring of trees.
  const pier = new THREE.BoxGeometry(34, 1.2, 3.4)
  const trunk = new THREE.CylinderGeometry(0.5, 0.7, 4, 6)
  const crown = new THREE.ConeGeometry(3.2, 7, 7)
  const pierGeoms = [placed(pier, 300, 1.1, 484, -0.35)]
  const treeGeoms: THREE.BufferGeometry[] = []
  for (let i = 0; i < 9; i += 1) {
    const angle = (i / 9) * Math.PI * 2 + 0.4
    const tx = 296 + Math.cos(angle) * 31
    const tz = 484 + Math.sin(angle) * 26
    treeGeoms.push(placed(trunk, tx, 2, tz))
    treeGeoms.push(placed(crown, tx, 7.5, tz))
  }

  // Airport: runway, terminal building and a control tower.
  const runway = new THREE.BoxGeometry(120, 0.5, 9)
  const terminal = new THREE.BoxGeometry(26, 5, 10)
  const tower = new THREE.CylinderGeometry(1.6, 2.2, 14, 10)
  const towerTop = new THREE.BoxGeometry(5, 2.4, 5)
  const runwayAngle = -0.32
  const runwayGeoms = [placed(runway, 330, 0.45, 860, runwayAngle)]
  const towerX = 352
  const towerZ = 843
  const buildingGeoms = [
    placed(terminal, 344, 2.7, 848, runwayAngle),
    placed(tower, towerX, 7, towerZ),
    placed(towerTop, towerX, 15.2, towerZ),
  ]

  const stoneMat = new THREE.MeshLambertMaterial({ color: '#b9c2ce' })
  const treeMat = new THREE.MeshLambertMaterial({ color: '#4d7a4a' })
  const asphaltMat = new THREE.MeshLambertMaterial({ color: '#5d6a7d' })

  const stoneMesh = new THREE.Mesh(mergeGeometries([
    ...zeroMileGeoms,
    ...deekshabhoomiGeoms,
    ...buildingGeoms,
  ]), stoneMat)
  stoneMesh.name = 'landmark-stone'
  group.add(stoneMesh)

  const treeMesh = new THREE.Mesh(mergeGeometries(treeGeoms), treeMat)
  treeMesh.name = 'landmark-trees'
  group.add(treeMesh)

  const runwayMesh = new THREE.Mesh(mergeGeometries(runwayGeoms), asphaltMat)
  runwayMesh.name = 'landmark-runway'
  group.add(runwayMesh)

  return {
    group,
    applyPalette(palette: Palette): void {
      // Landmarks follow the day/night palette, washed toward a warm sandstone
      // so the dome and obelisk read as monuments instead of ghost-white blobs.
      stoneMat.color.copy(palette.building).lerp(SAND, 0.55)
      treeMat.color.copy(palette.park)
      asphaltMat.color.copy(palette.road)
    },
    dispose(): void {
      for (const mesh of [...group.children]) {
        const m = mesh as THREE.Mesh
        m.geometry.dispose()
        ;(m.material as THREE.Material).dispose()
      }
      group.clear()
    },
  }
}