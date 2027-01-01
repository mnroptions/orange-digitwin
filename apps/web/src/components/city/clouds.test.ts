import { describe, expect, it } from 'vitest'
import { buildClouds } from './clouds'

describe('clouds', () => {
  it('hides the clouds at night and shows them in the day', () => {
    const clouds = buildClouds(4)
    clouds.update(1, 0, false)
    for (const sprite of clouds.group.children) expect(sprite.visible).toBe(false)
    clouds.update(1, 1, false)
    for (const sprite of clouds.group.children) expect(sprite.visible).toBe(true)
    clouds.dispose()
  })

  it('drifts the clouds with time but holds still under reduced motion', () => {
    const moved = buildClouds(3)
    const before = moved.group.children.map(c => c.position.x)
    moved.update(10, 1, false)
    const after = moved.group.children.map(c => c.position.x)
    expect(after).not.toEqual(before)
    moved.dispose()

    const still = buildClouds(3)
    const rest = still.group.children.map(c => c.position.x)
    still.update(10, 1, true)
    expect(still.group.children.map(c => c.position.x)).toEqual(rest)
    still.dispose()
  })

  it('builds the requested number of clouds and frees everything', () => {
    const clouds = buildClouds(6)
    expect(clouds.group.children).toHaveLength(6)
    expect(() => clouds.dispose()).not.toThrow()
  })
})