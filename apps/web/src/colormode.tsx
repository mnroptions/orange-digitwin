import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

export type ColorMode = 'light' | 'dark' | 'system'

export const STORAGE_KEY = 'twin:colormode'

export function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)').matches
    : false
}

/** The stored colour mode, defaulting to following the system. */
export function readColorMode(): ColorMode {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    if (value === 'light' || value === 'dark' || value === 'system') return value
  } catch {
    // Storage can be unavailable (private mode); fall through.
  }
  return 'system'
}

export function isDarkForMode(mode: ColorMode): boolean {
  if (mode === 'dark') return true
  if (mode === 'light') return false
  return systemPrefersDark()
}

/** Put the `.dark` class on <html> for the given mode. */
export function applyColorMode(mode: ColorMode): void {
  document.documentElement.classList.toggle('dark', isDarkForMode(mode))
}

interface ColorModeContextValue {
  mode: ColorMode
  setMode: (mode: ColorMode) => void
}

const ColorModeContext = createContext<ColorModeContextValue | null>(null)

export function ColorModeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ColorMode>(readColorMode)

  useEffect(() => {
    applyColorMode(mode)
  }, [mode])

  // While following the system, react to the OS colour scheme changing.
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => applyColorMode(readColorMode())
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const setMode = (next: ColorMode) => {
    setModeState(next)
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // Ignore storage failures; the mode still applies for this session.
    }
  }

  return <ColorModeContext.Provider value={{ mode, setMode }}>{children}</ColorModeContext.Provider>
}

export function useColorMode(): ColorModeContextValue {
  const ctx = useContext(ColorModeContext)
  if (!ctx) throw new Error('useColorMode must be used inside ColorModeProvider')
  return ctx
}