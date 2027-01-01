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
  /** Fade out labels by camera distance and keep only the nearest few. */
  update(cameraPos: THREE.Vector3): void
  applyPalette(palette: Palette): void
  dispose(): void
}

/** Labels fade between these camera distances and at most this many are shown. */
const LABEL_FADE_NEAR = 420
const LABEL_FADE_FAR = 1900
const LABEL_MAX = 12

const LABEL_HEIGHT = 6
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
  const sprites: { sprite: THREE.Sprite; texture: THREE.CanvasTexture; canvas: HTMLCanvasElement; name: string; ink: string; chip: string; border: string }[] = []
  let inkHex = ''
  let chipHex = ''
  let borderHex = ''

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
    const aspect = canvas.width / canvas.height
    sprite.scale.set(LABEL_HEIGHT * aspect, LABEL_HEIGHT, 1)
    sprite.position.set(s.x, DECK_TOP + 7.5, s.y)
    group.add(sprite)
    sprites.push({ sprite, texture, canvas, name: s.name, ink: inkHex, chip: chipHex, border: borderHex })
  }

  const repaint = (ink: string, chip: string, border: string): void => {
    if (ink === inkHex && chip === chipHex && border === borderHex) return
    inkHex = ink
    chipHex = chip
    borderHex = border
    for (const item of sprites) {
      drawLabel(item.canvas, item.name, ink, chip, border)
      item.texture.needsUpdate = true
      const aspect = item.canvas.width / item.canvas.height
      item.sprite.scale.set(LABEL_HEIGHT * aspect, LABEL_HEIGHT, 1)
    }
  }

  return {
    group,
    setVisible(visible: boolean): void {
      group.visible = visible
    },
    update(cameraPos: THREE.Vector3): void {
      // Nearest labels first; beyond LABEL_MAX the chips are hidden, and each
      // visible chip fades out between LABEL_FADE_NEAR and LABEL_FADE_FAR.
      const order = sprites
        .map((item, i) => ({ i, d: item.sprite.position.distanceTo(cameraPos) }))
        .sort((a, b) => a.d - b.d)
      for (let k = 0; k < order.length; k += 1) {
        const item = sprites[order[k].i]
        const alpha = Math.min(1, Math.max(0, (LABEL_FADE_FAR - order[k].d) / (LABEL_FADE_FAR - LABEL_FADE_NEAR)))
        const show = k < LABEL_MAX && alpha > 0.02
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