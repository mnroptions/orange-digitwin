// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { webglAvailable } from './webgl'

afterEach(() => {
  vi.restoreAllMocks()
})

function stubContext(value: unknown): void {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    (() => value) as unknown as typeof HTMLCanvasElement.prototype.getContext,
  )
}

describe('webglAvailable', () => {
  it('is true when a WebGL context can be created', () => {
    stubContext({})
    expect(webglAvailable()).toBe(true)
  })

  it('is false when getContext returns null', () => {
    stubContext(null)
    expect(webglAvailable()).toBe(false)
  })

  it('survives a throwing getContext', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(webglAvailable()).toBe(false)
  })
})