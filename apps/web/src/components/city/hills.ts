/**
 * Distant hills on the horizon: one instanced ring of low-poly ridges that
 * the fog fades into haze. They give the day and night frames a horizon to
 * rest on instead of an empty pale band, and read as a soft silhouette
 * against the sky at every hour.
 */
import * as THREE from 'three'
import type { Palette } from './scene'

export interface HillsLayer {
  mesh: THREE.InstancedMesh
  /** Tint the ridges from the palette; flat and unlit so they read as haze. */
  applyPalette(palette: Palette): void
  dispose(): void
}

/** City centre the ring is built around (same point the sky dome uses). */
const CENTER_X = 545
const CENTER_Z = 581

/** Deterministic PRNG so the ridge ring is the same every run. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const HILL_COUNT = 26

export function buildHills(): HillsLayer {
  const rand = mulberry32(20260101)
  const geom = new THREE.ConeGeometry(1, 1, 6, 1)
  // Fog is applied per instance below instead of by the material, so the far
  // ring can resist some of it and keep a second ridge line visible.
  const mat = new THREE.MeshBasicMaterial({ color: '#ffffff', fog: false })
  const mesh = new THREE.InstancedMesh(geom, mat, HILL_COUNT)
  mesh.name = 'hills'
  mesh.castShadow = false
  mesh.receiveShadow = false
  const matrix = new THREE.Matrix4()
  const quat = new THREE.Quaternion()
  const euler = new THREE.Euler()
  const pos = new THREE.Vector3()
  const scale = new THREE.Vector3()
  const rings: number[] = []
  const radii: number[] = []
  for (let i = 0; i < HILL_COUNT; i += 1) {
    // Two overlapping rings at different distances so the horizon has depth.
    const ring = i % 2
    rings.push(ring)
    const angle = ((i + rand() * 0.6) / HILL_COUNT) * Math.PI * 2 + ring * 0.11
    const radius = (ring === 0 ? 2300 : 3300) + rand() * 500
    radii.push(radius)
    // Heights stay low so no tip pokes above the horizon band as a lone
    // spike: the ring reads as one hazy ridge line, not floating cones.
    const height = (ring === 0 ? 180 : 220) + rand() * 150
    const width = 700 + rand() * 900
    pos.set(CENTER_X + Math.sin(angle) * radius, height / 2 - 20, CENTER_Z + Math.cos(angle) * radius)
    euler.set(0, rand() * Math.PI, 0)
    quat.setFromEuler(euler)
    scale.set(width, height, width * (0.7 + rand() * 0.6))
    matrix.compose(pos, quat, scale)
    mesh.setMatrixAt(i, matrix)
  }
  mesh.instanceMatrix.needsUpdate = true
  const tint = new THREE.Color()
  return {
    mesh,
    applyPalette(palette: Palette): void {
      // Day: distant land melts into the warm horizon haze, like aerial
      // perspective; night: a dark silhouette against the sky. The fog fades
      // both into the horizon band — but the far ring keeps more of its
      // colour, so the band reads as two layered ridges, not one flat wall.
      const day = palette.sky.clone().lerp(palette.haze, 0.45).multiplyScalar(0.86)
      const night = palette.skyTop.clone().lerp(palette.haze, 0.5)
      const base = night.clone().lerp(day, 1 - palette.nightFactor)
      const farBase = base.clone().lerp(palette.skyTop.clone().lerp(palette.haze, 0.35), 0.45)
      const fogColor = palette.sky.clone().lerp(palette.haze, 0.4)
      const t = 1 - palette.nightFactor
      const fogNear = 600 + 500 * t
      const fogFar = 2600 + 2000 * t
      for (let i = 0; i < HILL_COUNT; i += 1) {
        const factor = Math.min(1, Math.max(0, (radii[i] - fogNear) / (fogFar - fogNear)))
        const resist = rings[i] === 1 ? 0.55 : 1
        tint.copy(rings[i] === 1 ? farBase : base)
        tint.lerp(fogColor, factor * resist)
        mesh.setColorAt(i, tint)
      }
      if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true
    },
    dispose(): void {
      geom.dispose()
      mat.dispose()
    },
  }
}