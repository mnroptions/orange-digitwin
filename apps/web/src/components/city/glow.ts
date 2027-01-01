/**
 * Small helpers for the night glows of the city: a radial-glow sprite
 * texture and Points clouds built from it. Used for street lights, lake
 * reflections, station lamps and train headlights.
 */
import * as THREE from 'three'

const GLOW_SIZE = 32

let cachedGlow: THREE.DataTexture | null = null

/** One shared radial glow texture (white, alpha falloff, additive-friendly). */
export function glowTexture(): THREE.DataTexture {
  if (cachedGlow) return cachedGlow
  const data = new Uint8Array(GLOW_SIZE * GLOW_SIZE * 4)
  const center = (GLOW_SIZE - 1) / 2
  for (let y = 0; y < GLOW_SIZE; y += 1) {
    for (let x = 0; x < GLOW_SIZE; x += 1) {
      const dx = (x - center) / center
      const dy = (y - center) / center
      const r2 = dx * dx + dy * dy
      const a = Math.max(0, 1 - r2)
      const alpha = Math.round(255 * a * a * Math.sqrt(a))
      const i = (y * GLOW_SIZE + x) * 4
      data[i] = 255
      data[i + 1] = 255
      data[i + 2] = 255
      data[i + 3] = alpha
    }
  }
  const texture = new THREE.DataTexture(data, GLOW_SIZE, GLOW_SIZE, THREE.RGBAFormat)
  texture.needsUpdate = true
  cachedGlow = texture
  return texture
}

export interface GlowCloud {
  points: THREE.Points
  setOpacity(opacity: number): void
  dispose(): void
}

/**
 * A Points cloud of additive glow sprites at the given world positions.
 * Positions are world coordinates (x, y, z). One draw call.
 */
export function glowPoints(
  name: string,
  positions: ArrayLike<number>,
  color: string,
  size: number,
  opacity = 0
): GlowCloud {
  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  const mat = new THREE.PointsMaterial({
    color,
    size,
    map: glowTexture(),
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  })
  const points = new THREE.Points(geom, mat)
  points.name = name
  return {
    points,
    setOpacity(value: number): void {
      mat.opacity = value
      points.visible = value > 0.01
    },
    dispose(): void {
      geom.dispose()
      mat.dispose()
    },
  }
}