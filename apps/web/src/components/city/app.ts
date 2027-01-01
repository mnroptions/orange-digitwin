/**
 * City3D app factory: creates the renderer, scene layers, camera
 * controls, picking and the render loop. Loaded only on the /city page
 * via a dynamic import, so three.js stays out of the main chunk.
 */
import * as THREE from 'three'
import { trainsAt, minutesSinceIndiaMidnight, type Train } from '@twin/shared'
import { createScene } from './scene'
import { buildTerrain, type TerrainLayer } from './terrain'
import { buildBlocks, type BlocksLayer } from './blocks'
import { buildLines, type LinesLayer } from './lines'
import { buildTrainLayer, type TrainLayer } from './trains'
import { buildLandmarks, landmarkKeepOuts } from './landmarks'
import { buildLabels, type LabelsLayer } from './labels'
import { OrbitCam } from './controls'

export interface CityPick {
  kind: 'station' | 'train'
  id: string
}

export type CityView = 'sitabuldi' | 'airport' | 'city'

export interface CityAppOptions {
  /** Current time in milliseconds; the scene reads it every frame. */
  getTime: () => number
  /** True when the site is in dark mode right now. */
  isDark: () => boolean
  /** Called after a click/tap on a station or train, or with null for empty space. */
  onPick: (pick: CityPick | null) => void
}

export interface CityApp {
  refresh(): void
  zoomBy(factor: number): void
  resetView(): void
  /** Follow a train with the camera, or stop with null. */
  setFollow(id: string | null): void
  /** Fly the camera to a named view. */
  flyTo(view: CityView): void
  /** Show or hide the station name labels floating over the platforms. */
  setLabelsVisible(visible: boolean): void
  dispose(): void
}

const CITY_CENTER_X = 545
const CITY_CENTER_Z = 581
/** Sitabuldi interchange: midpoint of the orange and aqua platforms. */
const SITABULDI_X = 506.6
const SITABULDI_Z = 555.3
const VIEWS: Record<CityView, { x: number; z: number; radius: number }> = {
  sitabuldi: { x: SITABULDI_X, z: SITABULDI_Z, radius: 430 },
  airport: { x: 392, z: 901.9, radius: 620 },
  city: { x: CITY_CENTER_X, z: CITY_CENTER_Z, radius: 2400 },
}

export function createCityApp(container: HTMLElement, options: CityAppOptions): CityApp {
  // Phones get lighter detail: fewer stars, sparser street lights,
  // a coarser block grid, no shadows and a lower pixel ratio.
  const phone = window.matchMedia?.('(max-width: 768px)').matches === true
  const renderer = new THREE.WebGLRenderer({ antialias: !phone })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, phone ? 1.5 : 2))

  const view = createScene({ stars: phone ? 180 : 420 })
  const terrain: TerrainLayer = buildTerrain({ lightStep: phone ? 46 : 30 })
  const blocks: BlocksLayer = buildBlocks({ windowsPerBlock: phone ? 3 : 7, keepOut: landmarkKeepOuts(), step: phone ? 64 : 52 })
  const landmarks = buildLandmarks()
  const lines: LinesLayer = buildLines()
  const trains: TrainLayer = buildTrainLayer()
  const labels: LabelsLayer = buildLabels()
  view.scene.add(terrain.group, blocks.mesh, blocks.windowMesh, blocks.roofMesh, lines.group, trains.mesh, landmarks.group, labels.group)

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

  if (!phone) {
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    terrain.group.traverse((o) => { if (o instanceof THREE.Mesh) o.receiveShadow = true })
    blocks.mesh.castShadow = true
    blocks.mesh.receiveShadow = true
    landmarks.group.traverse((o) => { if (o instanceof THREE.Mesh) { o.castShadow = true; o.receiveShadow = true } })
    lines.group.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = true })
    trains.mesh.castShadow = true
  }

  const cam = new OrbitCam({
    // Default view: the whole metro framed from above, so the viaducts, trains
    // and the city shape read on the first paint. Sitabuldi stays one tap away.
    target: new THREE.Vector3(530, 0, 560),
    radius: 1200,
    theta: 0.6,
    phi: 1.2,
    minRadius: 150,
    maxRadius: 4500,
    reducedMotion,
    onInteract: () => {
      if (running && !document.hidden) step(performance.now())
    },
  })
  if (!reducedMotion) cam.setAutoOrbit(0.02)

  let currentTrains: Train[] = []
  let followId: string | null = null
  let destroyed = false
  let running = true
  let rafId = 0
  let timerId: number | undefined
  let last = performance.now()

  const step = (now: number): void => {
    const dt = Math.max(0, now - last)
    last = now
    if (document.hidden || destroyed) return
    const at = new Date(options.getTime())
    currentTrains = trainsAt(at)
    const palette = view.applyTime(minutesSinceIndiaMidnight(at) / 60, options.isDark())
    trains.update(currentTrains, palette.nightFactor)
    terrain.applyPalette(palette)
    blocks.applyPalette(palette)
    landmarks.applyPalette(palette)
    lines.applyPalette(palette)
    labels.applyPalette(palette)
    if (followId !== null) {
      const t = currentTrains.find((tr) => tr.id === followId)
      cam.setFollowTarget(t !== undefined ? { x: t.x, y: t.y } : null)
    }
    cam.update(view.camera, dt)
    labels.update(view.camera.position)
    renderer.render(view.scene, view.camera)
  }

  const rafLoop = (now: number): void => {
    if (!running || destroyed) return
    step(now)
    rafId = requestAnimationFrame(rafLoop)
  }

  const start = (): void => {
    last = performance.now()
    if (reducedMotion) {
      // Draw on demand instead of every frame when motion is reduced.
      step(last)
      timerId = window.setInterval(() => step(performance.now()), 5000)
    } else {
      rafId = requestAnimationFrame(rafLoop)
    }
  }

  const onVisibility = (): void => {
    if (document.hidden) {
      running = false
      if (rafId !== 0) cancelAnimationFrame(rafId)
      rafId = 0
      if (timerId !== undefined) {
        clearInterval(timerId)
        timerId = undefined
      }
    } else if (!destroyed && !running) {
      running = true
      start()
    }
  }

  const resize = (): void => {
    const w = container.clientWidth || 1
    const h = container.clientHeight || 1
    renderer.setSize(w, h)
    view.resize(w, h)
  }

  const observer = new ResizeObserver(resize)
  observer.observe(container)
  resize()

  // Picking: a click that barely moved is a tap, not a drag.
  const raycaster = new THREE.Raycaster()
  const ndc = new THREE.Vector2()
  let down: { x: number; y: number } | null = null
  const onPointerDown = (e: PointerEvent): void => {
    down = { x: e.clientX, y: e.clientY }
  }
  const onPointerUp = (e: PointerEvent): void => {
    if (down === null) return
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y)
    down = null
    if (moved > 6 || destroyed) return
    const rect = renderer.domElement.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return
    ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1)
    raycaster.setFromCamera(ndc, view.camera)
    const hits = raycaster.intersectObjects([lines.stationMesh, trains.mesh], false)
    const hit: THREE.Intersection | undefined = hits[0]
    if (hit === undefined) {
      options.onPick(null)
      return
    }
    const instanceId = hit.instanceId
    if (instanceId === undefined || instanceId === null) {
      options.onPick(null)
      return
    }
    if (hit.object === lines.stationMesh) {
      const id = lines.stationIds[instanceId]
      if (id !== undefined) options.onPick({ kind: 'station', id })
      else options.onPick(null)
      return
    }
    // Each train has CARS_PER_TRAIN instances; pick the whole train.
    const train = currentTrains[trains.trainAt(instanceId)]
    options.onPick(train !== undefined ? { kind: 'train', id: train.id } : null)
  }

  renderer.domElement.addEventListener('pointerdown', onPointerDown)
  renderer.domElement.addEventListener('pointerup', onPointerUp)
  document.addEventListener('visibilitychange', onVisibility)
  cam.attach(renderer.domElement)
  container.appendChild(renderer.domElement)

  start()

  return {
    refresh(): void {
      if (!destroyed && running && !document.hidden) step(performance.now())
    },
    zoomBy(factor: number): void {
      cam.zoomBy(factor)
    },
    resetView(): void {
      cam.resetView()
    },
    setFollow(id: string | null): void {
      followId = id
      if (id === null) {
        cam.setFollowTarget(null)
        return
      }
      const t = currentTrains.find((tr) => tr.id === id)
      cam.setFollowTarget(t !== undefined ? { x: t.x, y: t.y } : null)
    },
    flyTo(view: CityView): void {
      const v = VIEWS[view]
      cam.flyTo(v.x, v.z, v.radius)
    },
    setLabelsVisible(visible: boolean): void {
      labels.setVisible(visible)
      if (!document.hidden) step(performance.now())
    },
    dispose(): void {
      if (destroyed) return
      destroyed = true
      running = false
      if (rafId !== 0) cancelAnimationFrame(rafId)
      rafId = 0
      if (timerId !== undefined) {
        clearInterval(timerId)
        timerId = undefined
      }
      document.removeEventListener('visibilitychange', onVisibility)
      observer.disconnect()
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      renderer.domElement.removeEventListener('pointerup', onPointerUp)
      cam.dispose()
      terrain.dispose()
      blocks.dispose()
      lines.dispose()
      trains.dispose()
      landmarks.dispose()
      labels.dispose()
      view.dispose()
      renderer.dispose()
      if (renderer.domElement.parentElement === container) container.removeChild(renderer.domElement)
    },
  }
}