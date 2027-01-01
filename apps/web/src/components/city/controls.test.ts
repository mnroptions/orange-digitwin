// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { OrbitCam } from './controls'

const TARGET = new THREE.Vector3(545, 0, 581)

function makeCam(reducedMotion = true): OrbitCam {
  return new OrbitCam({
    target: TARGET.clone(),
    radius: 1500,
    theta: 0.55,
    phi: 1.02,
    minRadius: 250,
    maxRadius: 4500,
    reducedMotion,
    onInteract: () => {},
  })
}

function makeCamera(): THREE.PerspectiveCamera {
  return new THREE.PerspectiveCamera(45, 1, 1, 9000)
}

describe('OrbitCam', () => {
  it('places the camera around the target', () => {
    const cam = makeCam()
    const camera = makeCamera()
    cam.update(camera, 16)
    expect(camera.position.distanceTo(TARGET)).toBeCloseTo(1500, 3)
    expect(camera.position.y).toBeGreaterThan(0)
  })

  it('clamps zoom to the configured range', () => {
    const cam = makeCam()
    const camera = makeCamera()
    cam.zoomBy(0.001)
    cam.update(camera, 16)
    expect(camera.position.distanceTo(TARGET)).toBeCloseTo(250, 3)
    cam.zoomBy(1000)
    cam.update(camera, 16)
    expect(camera.position.distanceTo(TARGET)).toBeCloseTo(4500, 3)
  })

  it('damps motion unless reduced motion is requested', () => {
    const cam = makeCam(false)
    const camera = makeCamera()
    cam.zoomBy(1 / 1.15)
    cam.update(camera, 16)
    const partial = camera.position.distanceTo(TARGET)
    expect(partial).toBeGreaterThan(1500 / 1.15)
    cam.update(camera, 100000)
    expect(camera.position.distanceTo(TARGET)).toBeCloseTo(1500 / 1.15, 1)
    expect(cam.update(camera, 16)).toBe(false)
  })

  it('zooms with the mouse wheel', () => {
    const cam = makeCam()
    const el = document.createElement('div')
    cam.attach(el)
    const camera = makeCamera()
    cam.update(camera, 16)
    const before = camera.position.distanceTo(TARGET)
    el.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, cancelable: true }))
    cam.update(camera, 16)
    expect(camera.position.distanceTo(TARGET)).toBeLessThan(before)
  })

  it('turns the view with a drag', () => {
    const cam = makeCam()
    const el = document.createElement('div')
    cam.attach(el)
    const camera = makeCamera()
    cam.update(camera, 16)
    const before = camera.position.clone()
    el.dispatchEvent(new MouseEvent('pointerdown', { clientX: 100, clientY: 100, buttons: 0 }))
    el.dispatchEvent(new MouseEvent('pointermove', { clientX: 160, clientY: 100, buttons: 0 }))
    el.dispatchEvent(new MouseEvent('pointerup', { clientX: 160, clientY: 100, buttons: 0 }))
    cam.update(camera, 16)
    expect(camera.position.equals(before)).toBe(false)
  })

  it('restores the default view', () => {
    const cam = makeCam()
    const camera = makeCamera()
    cam.zoomBy(1 / 3)
    cam.update(camera, 16)
    cam.resetView()
    cam.update(camera, 16)
    expect(camera.position.distanceTo(TARGET)).toBeCloseTo(1500, 3)
  })

  it('orbits slowly until the user interacts', () => {
    const cam = makeCam()
    const camera = makeCamera()
    cam.setAutoOrbit(0.02)
    expect(cam.autoOrbit).toBe(true)
    cam.update(camera, 16)
    const before = camera.position.clone()
    cam.update(camera, 1000)
    expect(camera.position.equals(before)).toBe(false)
    // Any interaction stops the orbit.
    const el = document.createElement('div')
    cam.attach(el)
    el.dispatchEvent(new MouseEvent('pointerdown', { clientX: 100, clientY: 100, buttons: 0 }))
    expect(cam.autoOrbit).toBe(false)
  })

  it('flies to a position and follows a train', () => {
    const cam = makeCam()
    const camera = makeCamera()
    cam.flyTo(505, 555)
    cam.update(camera, 100000)
    expect(camera.position.distanceTo(new THREE.Vector3(505, 0, 555))).toBeCloseTo(1500, 0)
    cam.setFollowTarget({ x: 600, y: 400 })
    cam.update(camera, 100000)
    expect(camera.position.distanceTo(new THREE.Vector3(600, 0, 400))).toBeCloseTo(1500, 0)
    // Stopping the follow leaves the camera where it was.
    cam.setFollowTarget(null)
    cam.update(camera, 100000)
    expect(camera.position.distanceTo(new THREE.Vector3(600, 0, 400))).toBeCloseTo(1500, 0)
  })

  it('stops listening after dispose', () => {
    const cam = makeCam()
    const el = document.createElement('div')
    cam.attach(el)
    const camera = makeCamera()
    cam.update(camera, 16)
    const before = camera.position.clone()
    cam.dispose()
    el.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, cancelable: true }))
    cam.update(camera, 16)
    expect(camera.position.equals(before)).toBe(true)
  })
})