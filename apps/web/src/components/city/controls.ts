/**
 * Small orbit camera controls: drag to turn, right-drag or two
 * fingers to pan, wheel or pinch to zoom. Damped motion, instant
 * when the user prefers reduced motion.
 */
import * as THREE from 'three'

export interface OrbitCamOptions {
  target: THREE.Vector3
  radius: number
  theta: number
  phi: number
  minRadius: number
  maxRadius: number
  reducedMotion: boolean
  onInteract: () => void
}

const MIN_PHI = 0.15
const MAX_PHI = 1.45
const BOUNDS = { minX: -300, maxX: 1400, minZ: -300, maxZ: 1500 }

export class OrbitCam {
  private goal: { theta: number; phi: number; radius: number; target: THREE.Vector3 }
  private current: { theta: number; phi: number; radius: number; target: THREE.Vector3 }
  private defaults: OrbitCamOptions
  private el: HTMLElement | null = null
  private pointers = new Map<number, { x: number; y: number }>()
  private pinchDist = 0
  private options: OrbitCamOptions
  /** Radians per second of the cinematic orbit, or null when off. */
  private autoSpeed: number | null = null
  /** World position (map x, map y) of the followed train, if any. */
  private followTarget: { x: number; y: number } | null = null

  constructor(options: OrbitCamOptions) {
    this.options = options
    this.defaults = options
    this.goal = { theta: options.theta, phi: options.phi, radius: options.radius, target: options.target.clone() }
    this.current = { theta: options.theta, phi: options.phi, radius: options.radius, target: options.target.clone() }
  }

  get reducedMotion(): boolean {
    return this.options.reducedMotion
  }

  /** Start (or stop with null) the slow cinematic orbit. */
  setAutoOrbit(speed: number | null): void {
    this.autoSpeed = speed
  }

  get autoOrbit(): boolean {
    return this.autoSpeed !== null
  }

  /** Smoothly fly to a map position, optionally changing the radius. */
  flyTo(x: number, z: number, radius?: number): void {
    this.stopAutoOrbit()
    this.goal.target.set(x, 0, z)
    if (radius !== undefined) {
      this.goal.radius = Math.max(this.options.minRadius, Math.min(this.options.maxRadius, radius))
    }
  }

  /** Keep the camera centred on a moving train while it is set. */
  setFollowTarget(target: { x: number; y: number } | null): void {
    this.followTarget = target
    if (target !== null) this.stopAutoOrbit()
  }

  stopAutoOrbit(): void {
    this.autoSpeed = null
  }

  attach(el: HTMLElement): void {
    this.el = el
    el.addEventListener('pointerdown', this.onPointerDown)
    el.addEventListener('pointermove', this.onPointerMove)
    el.addEventListener('pointerup', this.onPointerUp)
    el.addEventListener('pointercancel', this.onPointerUp)
    el.addEventListener('wheel', this.onWheel, { passive: false })
    el.addEventListener('contextmenu', this.onContextMenu)
    el.style.touchAction = 'none'
  }

  /** Damp current toward goal and place the camera. Returns true if anything moved. */
  update(camera: THREE.PerspectiveCamera, dtMs: number): boolean {
    const k = this.options.reducedMotion ? 1 : 1 - Math.exp(-dtMs / 110)
    const c = this.current
    const g = this.goal
    const epsilon = 1e-4
    let moved = false
    // Cinematic orbit: slowly turn until the user takes over.
    if (this.autoSpeed !== null) {
      g.theta += this.autoSpeed * (dtMs / 1000)
      moved = true
    }
    // Following a train: keep the goal centred on it.
    if (this.followTarget !== null) {
      g.target.set(this.followTarget.x, 0, this.followTarget.y)
    }
    if (Math.abs(g.theta - c.theta) > epsilon) { c.theta += (g.theta - c.theta) * k; moved = true } else { c.theta = g.theta }
    if (Math.abs(g.phi - c.phi) > epsilon) { c.phi += (g.phi - c.phi) * k; moved = true } else { c.phi = g.phi }
    if (Math.abs(g.radius - c.radius) > epsilon) { c.radius += (g.radius - c.radius) * k; moved = true } else { c.radius = g.radius }
    const d = g.target.clone().sub(c.target)
    if (d.length() > epsilon) { c.target.addScaledVector(d, k); moved = true } else { c.target.copy(g.target) }

    const sinPhi = Math.sin(c.phi)
    camera.position.set(
      c.target.x + c.radius * sinPhi * Math.sin(c.theta),
      c.target.y + c.radius * Math.cos(c.phi),
      c.target.z + c.radius * sinPhi * Math.cos(c.theta)
    )
    camera.lookAt(c.target)
    return moved
  }

  zoomBy(factor: number): void {
    this.goal.radius = Math.max(this.options.minRadius, Math.min(this.options.maxRadius, this.goal.radius * factor))
    this.options.onInteract()
  }

  resetView(): void {
    this.goal = { theta: this.defaults.theta, phi: this.defaults.phi, radius: this.defaults.radius, target: this.defaults.target.clone() }
    this.options.onInteract()
  }

  dispose(): void {
    const el = this.el
    this.el = null
    this.pointers.clear()
    if (el === null) return
    el.removeEventListener('pointerdown', this.onPointerDown)
    el.removeEventListener('pointermove', this.onPointerMove)
    el.removeEventListener('pointerup', this.onPointerUp)
    el.removeEventListener('pointercancel', this.onPointerUp)
    el.removeEventListener('wheel', this.onWheel)
    el.removeEventListener('contextmenu', this.onContextMenu)
  }

  private onPointerDown = (e: PointerEvent): void => {
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    this.stopAutoOrbit()
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()]
      this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y)
    }
  }

  private onPointerMove = (e: PointerEvent): void => {
    const prev = this.pointers.get(e.pointerId)
    if (prev === undefined) return
    const dx = e.clientX - prev.x
    const dy = e.clientY - prev.y
    prev.x = e.clientX
    prev.y = e.clientY

    if (this.pointers.size === 1) {
      const pan = e.buttons === 2 || e.buttons === 4
      if (pan) {
        this.panBy(dx, dy)
      } else {
        this.goal.theta -= dx * 0.005
        this.goal.phi = Math.max(MIN_PHI, Math.min(MAX_PHI, this.goal.phi - dy * 0.005))
      }
    } else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y)
      if (this.pinchDist > 0 && dist > 0) {
        this.goal.radius = Math.max(this.options.minRadius, Math.min(this.options.maxRadius, this.goal.radius * (this.pinchDist / dist)))
      }
      this.pinchDist = dist
      this.panBy(dx / 2, dy / 2)
    }
    this.options.onInteract()
  }

  private onPointerUp = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId)
    if (this.pointers.size < 2) this.pinchDist = 0
  }

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault()
    this.stopAutoOrbit()
    this.zoomBy(e.deltaY < 0 ? 1 / 1.15 : 1.15)
  }

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault()
  }

  private panBy(dx: number, dy: number): void {
    const theta = this.current.theta
    const right = new THREE.Vector3(Math.cos(theta), 0, -Math.sin(theta))
    const forward = new THREE.Vector3(-Math.sin(theta), 0, -Math.cos(theta))
    const s = this.current.radius * 0.0016
    this.goal.target.addScaledVector(right, -dx * s)
    this.goal.target.addScaledVector(forward, dy * s)
    this.goal.target.x = Math.max(BOUNDS.minX, Math.min(BOUNDS.maxX, this.goal.target.x))
    this.goal.target.z = Math.max(BOUNDS.minZ, Math.min(BOUNDS.maxZ, this.goal.target.z))
    this.goal.target.y = 0
  }
}