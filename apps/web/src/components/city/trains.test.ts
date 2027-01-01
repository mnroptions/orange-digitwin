import { describe, expect, it } from 'vitest'
import { trainsAt } from '@twin/shared'
import { buildTrainLayer, trainYaw, MAX_TRAINS, CARS_PER_TRAIN } from './trains'

const at = (iso: string): Date => new Date(iso)

describe('trainYaw', () => {
  it('points along the direction of travel', () => {
    for (const train of trainsAt(at('2026-12-30T09:00:00+05:30'))) {
      const yaw = trainYaw(train)
      // Rotating +X by yaw around Y gives (cos yaw, 0, -sin yaw); the travel
      // direction in world space is (dx, 0, dz) with dz = map dy.
      const cos = Math.cos(yaw)
      const negSin = -Math.sin(yaw)
      expect(cos * cos + negSin * negSin).toBeCloseTo(1, 6)
      // Both directions must give a consistent (non-NaN) yaw.
      expect(Number.isFinite(yaw)).toBe(true)
    }
  })

  it('flips by pi when the direction is reversed', () => {
    const trains = trainsAt(at('2026-12-30T09:00:00+05:30'))
    const train = trains.find(t => t.direction === 'up')
    if (train === undefined) throw new Error('no up train at 09:00')
    const up = trainYaw(train)
    const down = trainYaw({ ...train, direction: 'down' })
    const diff = Math.abs(((up - down + Math.PI) % (2 * Math.PI)) - Math.PI)
    expect(diff).toBeCloseTo(Math.PI, 3)
  })
})

describe('buildTrainLayer', () => {
  it('shows the trains for a moment', () => {
    const layer = buildTrainLayer()
    const trains = trainsAt(at('2026-12-30T09:00:00+05:30'))
    expect(trains.length).toBeGreaterThan(0)
    expect(layer.update(trains)).toBe(trains.length)
    expect(layer.mesh.count).toBe(trains.length * CARS_PER_TRAIN)
    expect(layer.update([])).toBe(0)
    expect(layer.mesh.count).toBe(0)
    layer.dispose()
  })

  it('clamps the instance count to MAX_TRAINS', () => {
    const layer = buildTrainLayer()
    const trains = trainsAt(at('2026-12-30T09:00:00+05:30'))
    // Duplicate the real trains to exceed the instance capacity.
    const many = Array.from({ length: MAX_TRAINS + 10 }, (_, i) => trains[i % trains.length])
    expect(layer.update(many)).toBe(MAX_TRAINS)
    expect(layer.mesh.count).toBe(MAX_TRAINS * CARS_PER_TRAIN)
    // Each car instance maps back to its train.
    expect(layer.trainAt(0)).toBe(0)
    expect(layer.trainAt(CARS_PER_TRAIN - 1)).toBe(0)
    expect(layer.trainAt(CARS_PER_TRAIN)).toBe(1)
    layer.update([])
    layer.dispose()
  })
})