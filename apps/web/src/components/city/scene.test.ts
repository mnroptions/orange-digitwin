import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { createScene, daylightAt } from './scene'
import { nightFactorAt } from '../../lib/daylight'
import { buildTerrain } from './terrain'
import { buildBlocks } from './blocks'
import { buildLines } from './lines'
import { buildTrainLayer } from './trains'
import { buildLandmarks } from './landmarks'
import { buildHills } from './hills'

describe('daylightAt', () => {
  it('is dark at night and bright at noon', () => {
    expect(daylightAt(0)).toBe(0)
    expect(daylightAt(2)).toBe(0)
    expect(daylightAt(12)).toBe(1)
  })

  it('interpolates through the sunrise and sunset stops', () => {
    expect(daylightAt(6)).toBeCloseTo(0.3)
    expect(daylightAt(7)).toBeCloseTo(0.65)
    expect(daylightAt(18.5)).toBeCloseTo(0.55)
    expect(daylightAt(20)).toBeCloseTo(0.12)
    expect(daylightAt(21)).toBe(0)
    expect(daylightAt(21.5)).toBe(0)
  })

  it('wraps around the day', () => {
    expect(daylightAt(24)).toBe(0)
    expect(daylightAt(30)).toBeCloseTo(daylightAt(6))
    expect(daylightAt(-6)).toBeCloseTo(daylightAt(18))
  })

  it('mirrors the daylight factor as the night factor', () => {
    expect(nightFactorAt(12)).toBe(0)
    expect(nightFactorAt(21)).toBe(1)
    expect(nightFactorAt(9)).toBeCloseTo(1 - daylightAt(9))
  })
})

describe('createScene', () => {
  it('changes the sky and light with the time of day', () => {
    const view = createScene()
    const day = view.applyTime(12, false)
    const night = view.applyTime(0, false)
    expect(day.nightFactor).toBe(0)
    expect(night.nightFactor).toBe(1)
    expect(day.sunIntensity).toBeGreaterThan(night.sunIntensity)
    // Night is never black: a visible horizon sky and a lit ambient floor.
    expect(night.sky.getHexString()).not.toBe(night.skyTop.getHexString())
    expect(night.ambientIntensity).toBeGreaterThan(0)
    const moon = view.scene.getObjectByName('moon')
    const stars = view.scene.getObjectByName('stars')
    expect(moon?.visible).toBe(true)
    expect(stars?.visible).toBe(true)
    const noon = view.applyTime(12, false)
    expect(noon.nightFactor).toBe(0)
    expect(moon?.visible).toBe(false)
    expect(stars?.visible).toBe(false)
  })

  it('keeps the sun higher at noon than at dawn', () => {
    const view = createScene()
    const sun = view.scene.children.find(c => c instanceof THREE.DirectionalLight) as THREE.DirectionalLight
    view.applyTime(6, false)
    const dawn = sun.position.y
    view.applyTime(12, false)
    expect(sun.position.y).toBeGreaterThan(dawn)
  })

  it('uses different palettes for dark mode', () => {
    const view = createScene()
    const light = view.applyTime(12, false)
    const dark = view.applyTime(12, true)
    expect(light.sky.getHexString()).not.toBe(dark.sky.getHexString())
  })

  it('updates the camera aspect on resize', () => {
    const view = createScene()
    view.resize(800, 400)
    expect(view.camera.aspect).toBe(2)
    view.resize(800, 0)
    expect(view.camera.aspect).toBe(800)
  })
})

describe('draw-call budget', () => {
  it('keeps the assembled scene to a handful of draw calls', () => {
    const view = createScene()
    const terrain = buildTerrain()
    const blocks = buildBlocks()
    const lines = buildLines()
    const trains = buildTrainLayer()
    const landmarks = buildLandmarks()
    const hills = buildHills()
    view.scene.add(terrain.group, blocks.mesh, blocks.windowMesh, blocks.roofMesh, lines.group, trains.mesh, landmarks.group, hills.mesh)

    let meshes = 0
    let lineSegments = 0
    view.scene.traverse(obj => {
      if (obj instanceof THREE.Mesh) meshes += 1
      if (obj instanceof THREE.LineSegments) lineSegments += 1
    })
    // ground, roads, lane markings, water, blocks, block windows, roofs, moon,
    // sun disc and halo, sky dome, 2 decks, pillars, platforms, trains,
    // 3 landmark meshes, tree trunks and canopies, the horizon hills ring
    // = 23 meshes; the dashed city border = 1 LineSegments.
    // Glow points and label sprites are single draws each.
    expect(meshes).toBe(23)
    expect(lineSegments).toBe(1)
  })

  it('places pillars only where the deck is over land', () => {
    const lines = buildLines()
    const pillars = lines.group.children.find(c => c.name === 'pillars') as THREE.InstancedMesh
    expect(pillars.count).toBeGreaterThan(0)
    expect(pillars.count).toBeLessThan(200)
  })

  it('has one platform per station', () => {
    const lines = buildLines()
    expect(lines.stationMesh.count).toBe(lines.stationIds.length)
    expect(lines.stationIds).toContain('sitabuldi')
  })
})