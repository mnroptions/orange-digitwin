/**
 * Soft drifting clouds for the day sky: a handful of sprites with a generated
 * radial-gradient texture, placed as a low horizon bank around the city and
 * moved slowly with elapsed time. They fade out with the daylight so the night
 * sky keeps its stars, and they hold still under reduced motion.
 */
import * as THREE from 'three'

export interface CloudLayer {
  /** Add the cloud group to the scene. */
  group: THREE.Group
  /** Move the clouds by dt seconds; opacity follows the day factor (0 at night). */
  update(dt: number, dayFactor: number, reducedMotion: boolean): void
  dispose(): void
}

interface Cloud {
  sprite: THREE.Sprite
  /** Azimuth around the city, in radians. */
  theta: number
  /**
   * Height above the ground. The default camera only shows a thin band of sky
   * at the horizon, so the cloud bank sits just above it instead of high up:
   * anything higher would fall outside the first paint's frame.
   */
  height: number
  /** Radians per second; zero-ish so the drift reads calm. */
  speed: number
  /** Opacity at full daylight. */
  baseOpacity: number
  /** Distance from the city centre, in world units. */
  radius: number
}

const CITY_X = 545
const CITY_Z = 581
/** Azimuth the default desktop camera looks toward, in radians. */
const FORWARD_AZ = 5.09

/** Deterministic PRNG so the cloud field is the same every time. */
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

/**
 * A soft white puff texture, drawn once on an offscreen canvas. Without a
 * document (unit tests run in node) there is nothing to draw on, and the
 * sprites simply carry no map.
 */
function cloudTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  if (ctx !== null) {
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    // Three overlapping radial gradients read as one fluffy cloud.
    const puffs: Array<[number, number, number]> = [
      [96, 78, 46],
      [150, 66, 56],
      [196, 82, 40],
    ]
    for (const [x, y, r] of puffs) {
      const g = ctx.createRadialGradient(x, y, r * 0.25, x, y, r)
      g.addColorStop(0, 'rgba(255, 255, 255, 0.85)')
      g.addColorStop(0.6, 'rgba(255, 255, 255, 0.38)')
      g.addColorStop(1, 'rgba(255, 255, 255, 0)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

export function buildClouds(count: number): CloudLayer {
  const rand = mulberry32(20260101)
  const texture = cloudTexture()
  const group = new THREE.Group()
  group.name = 'clouds'
  const clouds: Cloud[] = []
  for (let i = 0; i < count; i += 1) {
    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      fog: false,
      opacity: 0,
    })
    const sprite = new THREE.Sprite(material)
    const width = 500 + rand() * 400
    sprite.scale.set(width, width * 0.45, 1)
    const cloud: Cloud = {
      sprite,
      // Even ring around the city, centred on the azimuth the default camera
      // looks toward, so the first paint always has clouds in frame. Jitter keeps
      // the bank from reading as a straight line.
      theta: FORWARD_AZ + ((i + 0.5) / count - 0.5) * Math.PI * 2 + (rand() - 0.5) * 0.5,
      // The default desktop frame top sits at ~+1.6 deg elevation and the hill
      // ring fills the strip above it, so clouds cross the horizon at slightly
      // below eye level: a low bank against the far slopes, inside the frame.
      height: 90 + rand() * 80,
      radius: 1500 + rand() * 700,
      speed: 0.006 + rand() * 0.006,
      baseOpacity: 0.55 + rand() * 0.35,
    }
    clouds.push(cloud)
    group.add(sprite)
  }

  const place = (cloud: Cloud): void => {
    cloud.sprite.position.set(
      CITY_X + Math.cos(cloud.theta) * cloud.radius,
      cloud.height,
      CITY_Z + Math.sin(cloud.theta) * cloud.radius,
    )
  }
  for (const cloud of clouds) place(cloud)

  return {
    group,
    update(dt: number, dayFactor: number, reducedMotion: boolean): void {
      if (!reducedMotion) {
        for (const cloud of clouds) {
          cloud.theta += cloud.speed * dt
          place(cloud)
        }
      }
      for (const cloud of clouds) {
        const opacity = cloud.baseOpacity * dayFactor
        cloud.sprite.material.opacity = opacity
        cloud.sprite.visible = opacity > 0.01
      }
    },
    dispose(): void {
      for (const cloud of clouds) cloud.sprite.material.dispose()
      texture?.dispose()
      group.clear()
    },
  }
}