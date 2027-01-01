/**
 * WebGL availability check, kept in its own module so that the
 * three.js app module is only ever pulled in by the dynamic import
 * on the /city page.
 */
export function webglAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl')
    return gl !== null
  } catch {
    return false
  }
}