/**
 * Scene setup for the 3D city: camera, light, fog, sky and the day/night
 * palette that follows India time. Night is a deep blue sky with a warm
 * horizon glow, a moon and stars — never a black screen.
 */
import * as THREE from 'three'

export interface Palette {
  /** Horizon colour of the sky; also the fog colour. */
  sky: THREE.Color
  /** Zenith colour of the sky. */
  skyTop: THREE.Color
  /** Warm band hugging the horizon, like real atmospheric haze. */
  haze: THREE.Color
  ground: THREE.Color
  park: THREE.Color
  road: THREE.Color
  border: THREE.Color
  water: THREE.Color
  building: THREE.Color
  roof: THREE.Color
  pillar: THREE.Color
  platform: THREE.Color
  sun: THREE.Color
  sunIntensity: number
  hemiSky: THREE.Color
  hemiGround: THREE.Color
  hemiIntensity: number
  /** Soft floor light so nothing ever goes fully black at night. */
  ambientIntensity: number
  /** 0 at full day, 1 at full night; drives every glow in the scene. */
  nightFactor: number
}

const DAY_STOPS: [number, number][] = [
  [0, 0],
  [4.5, 0],
  [6, 0.3],
  [8, 1],
  [16.5, 1],
  [18.5, 0.55],
  [20, 0.15],
  [21.5, 0],
  [24, 0],
]

/** Daylight factor 0..1 for an hour of the India day (piecewise linear). */
export function daylightAt(hour: number): number {
  const h = ((hour % 24) + 24) % 24
  for (let i = 0; i < DAY_STOPS.length - 1; i += 1) {
    const [h0, v0] = DAY_STOPS[i]
    const [h1, v1] = DAY_STOPS[i + 1]
    if (h >= h0 && h <= h1) {
      const t = h1 === h0 ? 0 : (h - h0) / (h1 - h0)
      return v0 + (v1 - v0) * t
    }
  }
  return 0
}

interface PaletteBase {
  sky: string
  skyTop: string
  haze: string
  ground: string
  park: string
  road: string
  border: string
  water: string
  building: string
  roof: string
  pillar: string
  platform: string
  sun: string
  sunIntensity: number
  hemiSky: string
  hemiGround: string
  hemiIntensity: number
  ambientIntensity: number
}

const LIGHT_DAY: PaletteBase = {
  sky: '#c3d7ea',
  skyTop: '#5588cc',
  haze: '#f2e3c8',
  ground: '#c2d0ac',
  park: '#8ab873',
  road: '#a7b3c5',
  border: '#97a6bb',
  water: '#82b6e0',
  building: '#d8dfe9',
  roof: '#b0604a',
  pillar: '#b6c1d0',
  platform: '#cbd4e0',
  sun: '#ffe9c4',
  sunIntensity: 3.2,
  hemiSky: '#e4edf7',
  hemiGround: '#b7c1ae',
  hemiIntensity: 1.9,
  ambientIntensity: 0.25,
}

const LIGHT_NIGHT: PaletteBase = {
  sky: '#2e4c7e',
  skyTop: '#142040',
  haze: '#4d4a68',
  ground: '#3d4a63',
  park: '#2c4a3a',
  road: '#46536e',
  border: '#5a6a88',
  water: '#274b70',
  building: '#3a4763',
  roof: '#2b3450',
  pillar: '#42506c',
  platform: '#455370',
  sun: '#a9bcdd',
  sunIntensity: 0.55,
  hemiSky: '#31456b',
  hemiGround: '#1a2233',
  hemiIntensity: 0.85,
  ambientIntensity: 0.45,
}

const DARK_DAY: PaletteBase = {
  sky: '#a9c3da',
  skyTop: '#3f72ba',
  haze: '#eeddc2',
  ground: '#aabd92',
  park: '#7fb46b',
  road: '#9dabbd',
  border: '#8e9eb2',
  water: '#6fa8d6',
  building: '#c6d1e0',
  roof: '#a25a44',
  pillar: '#a4b1c2',
  platform: '#b8c3d2',
  sun: '#ffe9c4',
  sunIntensity: 3.2,
  hemiSky: '#d5e3f2',
  hemiGround: '#a9b39c',
  hemiIntensity: 1.75,
  ambientIntensity: 0.25,
}

const DARK_NIGHT: PaletteBase = {
  sky: '#28497c',
  skyTop: '#101a33',
  haze: '#454060',
  ground: '#40507a',
  park: '#2f5a44',
  road: '#374662',
  border: '#4a5a7c',
  water: '#1a3a5c',
  building: '#31405e',
  roof: '#232c46',
  pillar: '#3a4a68',
  platform: '#364562',
  sun: '#8fa6cc',
  sunIntensity: 1.6,
  hemiSky: '#2c3d5e',
  hemiGround: '#141d2e',
  hemiIntensity: 2.0,
  ambientIntensity: 0.5,
}

const tmpColor = new THREE.Color()
const tmpColorB = new THREE.Color()

function mixColor(from: string, to: string, t: number): THREE.Color {
  tmpColor.set(from)
  tmpColorB.set(to)
  return tmpColor.lerp(tmpColorB, t).clone()
}

function lerpPalette(night: PaletteBase, day: PaletteBase, t: number): Palette {
  return {
    sky: mixColor(night.sky, day.sky, t),
    skyTop: mixColor(night.skyTop, day.skyTop, t),
    haze: mixColor(night.haze, day.haze, t),
    ground: mixColor(night.ground, day.ground, t),
    park: mixColor(night.park, day.park, t),
    road: mixColor(night.road, day.road, t),
    border: mixColor(night.border, day.border, t),
    water: mixColor(night.water, day.water, t),
    building: mixColor(night.building, day.building, t),
    roof: mixColor(night.roof, day.roof, t),
    pillar: mixColor(night.pillar, day.pillar, t),
    platform: mixColor(night.platform, day.platform, t),
    sun: mixColor(night.sun, day.sun, t),
    sunIntensity: night.sunIntensity + (day.sunIntensity - night.sunIntensity) * t,
    hemiSky: mixColor(night.hemiSky, day.hemiSky, t),
    hemiGround: mixColor(night.hemiGround, day.hemiGround, t),
    hemiIntensity: night.hemiIntensity + (day.hemiIntensity - night.hemiIntensity) * t,
    ambientIntensity: night.ambientIntensity + (day.ambientIntensity - night.ambientIntensity) * t,
    nightFactor: 1 - t,
  }
}

const SKY_RADIUS = 6000

/**
 * Paints the sky gradient into per-vertex colours of the dome. Vertex
 * colours are sampled by every GPU/driver the same way, unlike a tiny
 * data texture whose filtering can misbehave on software renderers.
 */
function paintSky(colors: Float32Array, elevations: Float32Array, horizon: THREE.Color, top: THREE.Color, haze: THREE.Color): string {
  const key = `${horizon.getHexString()}|${top.getHexString()}|${haze.getHexString()}`
  // Re-paint only when the gradient actually changed.
  if (key === lastSkyKey) return key
  lastSkyKey = key
  const from = new THREE.Color()
  const to = new THREE.Color()
  const warm = new THREE.Color()
  for (let i = 0; i < colors.length / 3; i += 1) {
    // t = 0 at the nadir, 0.5 the horizon, 1 the zenith.
    const t = (elevations[i] + 1) / 2
    let c: THREE.Color
    if (t <= 0.5) {
      // Below the horizon the ground hides the dome; keep it at the horizon colour.
      c = warm.copy(horizon)
    } else {
      const u = (t - 0.5) * 2
      // Most of the colour change happens near the horizon, like a real sky.
      c = from.copy(horizon).lerp(to.copy(top), Math.pow(u, 0.5))
      // A warm haze band hugging the horizon, fading out by a third of the sky.
      const glow = Math.pow(Math.max(0, 1 - u / 0.35), 2) * 0.4
      if (glow > 0) c.lerp(warm.copy(haze), glow)
    }
    colors[i * 3] = c.r
    colors[i * 3 + 1] = c.g
    colors[i * 3 + 2] = c.b
  }
  return key
}

let lastSkyKey = ''

/** Deterministic PRNG so the star field is the same every time. */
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

export interface SceneView {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  /** Apply the palette for an India hour and dark-mode flag; returns the palette. */
  applyTime(hour: number, dark: boolean): Palette
  resize(width: number, height: number): void
  /** Free the sky dome, moon and star geometry. */
  dispose(): void
}

export function createScene(options?: { stars?: number }): SceneView {
  const scene = new THREE.Scene()
  scene.fog = new THREE.Fog('#e7edf4', 1500, 5600)

  const camera = new THREE.PerspectiveCamera(45, 1, 1, 12000)

  // A real sky dome: the gradient follows the world horizon, so tilting or
  // orbiting the camera keeps the blue overhead and the haze at the horizon.
  const domeGeom = new THREE.SphereGeometry(SKY_RADIUS, 32, 24)
  const domePos = domeGeom.getAttribute('position')
  const skyColors = new Float32Array(domePos.count * 3)
  const domeElevations = new Float32Array(domePos.count)
  for (let i = 0; i < domePos.count; i += 1) {
    domeElevations[i] = domePos.getY(i) / SKY_RADIUS
  }
  domeGeom.setAttribute('color', new THREE.BufferAttribute(skyColors, 3))
  const domeMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })
  const dome = new THREE.Mesh(domeGeom, domeMat)
  dome.name = 'sky-dome'
  dome.position.set(545, 0, 581)
  scene.add(dome)

  const sun = new THREE.DirectionalLight('#ffe9c4', 2)
  sun.position.set(2200, 2400, 900)
  sun.shadow.camera.left = -1400
  sun.shadow.camera.right = 1400
  sun.shadow.camera.top = 1400
  sun.shadow.camera.bottom = -1400
  sun.shadow.camera.near = 100
  sun.shadow.camera.far = 9000
  sun.shadow.mapSize.set(1024, 1024)
  scene.add(sun)
  scene.add(sun.target)
  sun.target.position.set(545, 0, 581)

  const hemi = new THREE.HemisphereLight('#e4edf7', '#b7c1ae', 1.15)
  scene.add(hemi)

  const ambient = new THREE.AmbientLight('#8fa3c8', 0.3)
  scene.add(ambient)

  // Moon: a pale disc opposite the sun, visible only at night.
  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(140, 20, 20),
    new THREE.MeshBasicMaterial({ color: '#eef2fb', transparent: true, opacity: 0, fog: false })
  )
  moon.name = 'moon'
  scene.add(moon)

  // Stars on a dome, deterministic so tests and users see the same sky.
  const starCount = options?.stars ?? 420
  const rand = mulberry32(20261231)
  const starPositions = new Float32Array(starCount * 3)
  for (let i = 0; i < starCount; i += 1) {
    const theta = rand() * Math.PI * 2
    const y = 0.12 + rand() * 0.88
    const r = Math.sqrt(1 - y * y)
    starPositions[i * 3] = 545 + Math.cos(theta) * r * 5200
    starPositions[i * 3 + 1] = y * 5200
    starPositions[i * 3 + 2] = 581 + Math.sin(theta) * r * 5200
  }
  const starGeom = new THREE.BufferGeometry()
  starGeom.setAttribute('position', new THREE.BufferAttribute(starPositions, 3))
  const starMat = new THREE.PointsMaterial({ color: '#dfe6f5', size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false })
  const stars = new THREE.Points(starGeom, starMat)
  stars.name = 'stars'
  scene.add(stars)

  return {
    scene,
    camera,
    applyTime(hour: number, dark: boolean): Palette {
      const t = daylightAt(hour)
      const palette = lerpPalette(dark ? DARK_NIGHT : LIGHT_NIGHT, dark ? DARK_DAY : LIGHT_DAY, t)
      paintSky(skyColors, domeElevations, palette.sky, palette.skyTop, palette.haze)
      ;(domeGeom.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true
      const fog = scene.fog as THREE.Fog
      fog.color.copy(palette.sky)
      fog.near = 900 + 600 * t
      fog.far = 4200 + 1400 * t
      sun.color.copy(palette.sun)
      sun.intensity = palette.sunIntensity
      sun.castShadow = t > 0.35
      hemi.color.copy(palette.hemiSky)
      hemi.groundColor.copy(palette.hemiGround)
      hemi.intensity = palette.hemiIntensity
      ambient.intensity = palette.ambientIntensity
      // Sun arcs east (+X) to west (−X) between 6 and 18; the moon mirrors it.
      const arc = Math.min(1, Math.max(0, (hour - 6) / 12))
      const altitude = Math.sin(Math.PI * arc)
      const azimuth = Math.PI * arc
      const sunX = Math.cos(azimuth) * 2400
      const sunY = 400 + altitude * 2600
      sun.position.set(sunX, sunY, 900)
      moon.position.set(545 - (sunX - 545) * 1.6, Math.max(600, 9000 - sunY), 581 - (900 - 581) * 1.6)
      ;(moon.material as THREE.MeshBasicMaterial).opacity = palette.nightFactor
      moon.visible = palette.nightFactor > 0.03
      starMat.opacity = palette.nightFactor * 0.9
      stars.visible = palette.nightFactor > 0.03
      return palette
    },
    resize(width: number, height: number): void {
      camera.aspect = width / Math.max(1, height)
      camera.updateProjectionMatrix()
    },
    dispose(): void {
      domeGeom.dispose()
      domeMat.dispose()
      moon.geometry.dispose()
      ;(moon.material as THREE.MeshBasicMaterial).dispose()
      starGeom.dispose()
      starMat.dispose()
      scene.clear()
    },
  }
}