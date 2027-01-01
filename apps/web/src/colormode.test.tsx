// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { STORAGE_KEY, applyColorMode, isDarkForMode, readColorMode, systemPrefersDark } from './colormode'

afterEach(() => {
  localStorage.clear()
  document.documentElement.className = ''
})

describe('readColorMode', () => {
  it('defaults to system and reads the stored mode', () => {
    expect(readColorMode()).toBe('system')
    localStorage.setItem(STORAGE_KEY, 'dark')
    expect(readColorMode()).toBe('dark')
    localStorage.setItem(STORAGE_KEY, 'not-a-mode')
    expect(readColorMode()).toBe('system')
  })
})

describe('applyColorMode', () => {
  it('toggles the dark class on the html element', () => {
    applyColorMode('dark')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    applyColorMode('light')
    expect(document.documentElement.classList.contains('dark')).toBe(false)
    applyColorMode('system')
    expect(document.documentElement.classList.contains('dark')).toBe(systemPrefersDark())
  })
})

describe('isDarkForMode', () => {
  it('maps modes to dark mode', () => {
    expect(isDarkForMode('dark')).toBe(true)
    expect(isDarkForMode('light')).toBe(false)
    expect(isDarkForMode('system')).toBe(systemPrefersDark())
  })
})