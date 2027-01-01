/**
 * Station name labels: small canvas-texture sprites floating above each
 * station platform, so the 3D city reads like a map. Sprites are not
 * Meshes, so they do not count against the draw-call budget.
 */
import * as THREE from 'three'
import { getStations } from '@twin/shared'
import { DECK_TOP } from './lines'
import type { Palette } from './scene'

export interface LabelsLayer {
  group: THREE.Group
  /** Show or hide every label at once (toolbar toggle). */
  setVisible(visible: boolean): void
  /**
   * Scale labels to a constant on-screen size, fade out the far ones and
   * skip chips that would pile on top of a nearer one. `unitsPerPixel` is
   * how many world units one screen pixel covers at unit distance, so a
   * label stays LABEL_PX pixels tall at any zoom.
   */
  update(camera: THREE.PerspectiveCamera, unitsPerPixel: number): void
  applyPalette(palette: Palette): void
  dispose(): void
}

/** Labels fade between these camera distances and at most this many are shown. */
const LABEL_FADE_NEAR = 500
const LABEL_FADE_FAR = 2400
const LABEL_MAX = 12

/** Labels keep this on-screen height in pixels, whatever the camera distance. */
const LABEL_PX = 11
/** World-height clamps so labels never become specks or billboards. */
const LABEL_MIN_WORLD = 4
const LABEL_MAX_WORLD = 30
/** Screen-space padding around a chip before it counts as overlapping. */
const LABEL_GAP = 4
const tmpNdc = new THREE.Vector3()
const FONT = '600 34px ui-sans-serif, system-ui, sans-serif'
const PADDING_X = 18
const CANVAS_H = 56

function drawLabel(canvas: HTMLCanvasElement, name: string, ink: string, chip: string, border: string): void {
  const ctx = canvas.getContext('2d')
  if (ctx === null) return
  ctx.font = FONT
  const textWidth = Math.ceil(ctx.measureText(name).width)
  const w = textWidth + PADDING_X * 2
  canvas.width = w
  canvas.height = CANVAS_H
  ctx.clearRect(0, 0, w, CANVAS_H)
  // Rounded chip background.
  const r = CANVAS_H / 2
  ctx.beginPath()
  ctx.moveTo(r, 1)
  ctx.lineTo(w - r, 1)
  ctx.arc(w - r, r, r - 1, -Math.PI / 2, Math.PI / 2)
  ctx.lineTo(r, CANVAS_H - 1)
  ctx.arc(r, r, r - 1, Math.PI / 2, (3 * Math.PI) / 2)
  ctx.closePath()
  ctx.fillStyle = chip
  ctx.fill()
  ctx.strokeStyle = border
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.font = FONT
  ctx.fillStyle = ink
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(name, w / 2, CANVAS_H / 2 + 1)
}

export function buildLabels(): LabelsLayer {
  const group = new THREE.Group()
  group.name = 'labels'
  const stations = getStations()
  const sprites: { sprite: THREE.Sprite; texture: THREE.CanvasTexture; canvas: HTMLCanvasElement; name: string; ink: string; chip: string; border: string; lastD: number }[] = []
  let inkHex = ''
  let chipHex = ''
  let borderHex = ''
  let unitsPerPixel = 0

  // A label of `d` world units from the camera gets a world height that keeps
  // it LABEL_PX pixels on screen, with its bottom edge just above the deck.
  const applyScale = (item: (typeof sprites)[number], d: number): void => {
    item.lastD = d
    const h = Math.min(LABEL_MAX_WORLD, Math.max(LABEL_MIN_WORLD, LABEL_PX * unitsPerPixel * d))
    const aspect = item.canvas.width / item.canvas.height
    item.sprite.scale.set(h * aspect, h, 1)
    item.sprite.position.y = DECK_TOP + 2.5 + h / 2
  }

  for (const s of stations) {
    const canvas = document.createElement('canvas')
    drawLabel(canvas, s.name, '#1f2937', 'rgba(255,255,255,0.88)', 'rgba(31,41,55,0.35)')
    inkHex = '#1f2937'
    chipHex = 'rgba(255,255,255,0.88)'
    borderHex = 'rgba(31,41,55,0.35)'
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.minFilter = THREE.LinearFilter
    const mat = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false })
    const sprite = new THREE.Sprite(mat)
    sprite.name = `label-${s.id}`
    sprite.position.set(s.x, DECK_TOP + 7.5, s.y)
    group.add(sprite)
    sprites.push({ sprite, texture, canvas, name: s.name, ink: inkHex, chip: chipHex, border: borderHex, lastD: 1200 })
  }

  const repaint = (ink: string, chip: string, border: string): void => {
    if (ink === inkHex && chip === chipHex && border === borderHex) return
    inkHex = ink
    chipHex = chip
    borderHex = border
    for (const item of sprites) {
      drawLabel(item.canvas, item.name, ink, chip, border)
      item.texture.needsUpdate = true
      if (unitsPerPixel > 0) applyScale(item, item.lastD)
    }
  }

  return {
    group,
    setVisible(visible: boolean): void {
      group.visible = visible
    },
    update(camera: THREE.PerspectiveCamera, pxToWorld: number): void {
      if (pxToWorld > 0) unitsPerPixel = pxToWorld
      // Nearest labels first; beyond LABEL_MAX the chips are hidden, and each
      // visible chip fades out between LABEL_FADE_NEAR and LABEL_FADE_FAR.
      const order = sprites
        .map((item, i) => ({ i, d: item.sprite.position.distanceTo(camera.position) }))
        .sort((a, b) => a.d - b.d)
      // Viewport size in pixels, derived from the same factor the app passes,
      // so chips can be tested for overlap in screen space.
      const vpHeight = unitsPerPixel > 0 ? (2 * Math.tan((camera.fov * Math.PI) / 360)) / unitsPerPixel : 0
      const vpWidth = vpHeight * camera.aspect
      // Screen rectangles of the chips already shown, so two labels never
      // pile on top of each other in the dense downtown cluster.
      const placed: { x: number; y: number; w: number; h: number }[] = []
      camera.updateMatrixWorld()
      for (let k = 0; k < order.length; k += 1) {
        const item = sprites[order[k].i]
        applyScale(item, order[k].d)
        const alpha0 = Math.min(1, Math.max(0, (LABEL_FADE_FAR - order[k].d) / (LABEL_FADE_FAR - LABEL_FADE_NEAR)))
        let alpha = alpha0
        let show = k < LABEL_MAX && alpha > 0.02
        if (show && vpHeight > 0) {
          const hPx = item.sprite.scale.y / Math.max(0.0001, unitsPerPixel * order[k].d)
          const wPx = hPx * (item.canvas.width / item.canvas.height)
          tmpNdc.copy(item.sprite.position).project(camera)
          const cx = (tmpNdc.x * 0.5 + 0.5) * vpWidth
          const cy = (0.5 - tmpNdc.y * 0.5) * vpHeight
          const rect = { x: cx - wPx / 2 - LABEL_GAP, y: cy - hPx / 2 - LABEL_GAP, w: wPx + LABEL_GAP * 2, h: hPx + LABEL_GAP * 2 }
          // Sprites are anchored to their station, so a chip near the window
          // border would slice in half; fade it out instead of clipping it.
          const penX = Math.max(0, rect.x + rect.w - vpWidth) + Math.max(0, -rect.x)
          const penY = Math.max(0, rect.y + rect.h - vpHeight) + Math.max(0, -rect.y)
          const pen = Math.max(penX / Math.max(1, rect.w), penY / Math.max(1, rect.h))
          if (pen > 0) {
            alpha *= Math.max(0, 1 - 2 * pen)
            if (alpha <= 0.02) show = false
          }
          if (placed.some((r) => rect.x < r.x + r.w && r.x < rect.x + rect.w && rect.y < r.y + r.h && r.y < rect.y + rect.h)) show = false
          else if (show) placed.push(rect)
        }
        item.sprite.visible = show
        if (show) (item.sprite.material as THREE.SpriteMaterial).opacity = alpha
      }
    },
    applyPalette(palette: Palette): void {
      // Day: light chip with dark ink; night: dark chip with pale ink.
      const night = palette.nightFactor
      const ink = night > 0.5 ? '#e6edf9' : '#1f2937'
      const chip = night > 0.5 ? 'rgba(16,24,42,0.82)' : 'rgba(255,255,255,0.88)'
      const border = night > 0.5 ? 'rgba(230,237,249,0.35)' : 'rgba(31,41,55,0.35)'
      repaint(ink, chip, border)
    },
    dispose(): void {
      for (const item of sprites) {
        item.texture.dispose()
        ;(item.sprite.material as THREE.SpriteMaterial).dispose()
      }
      sprites.length = 0
      group.clear()
    },
  }
}