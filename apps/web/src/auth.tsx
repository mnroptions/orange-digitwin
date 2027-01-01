import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { apiFetch, type ApiUser } from './lib/api'

export type AuthStatus = 'loading' | 'authed' | 'anon'

interface AuthContextValue {
  user: ApiUser | null
  status: AuthStatus
  login: (username: string, password: string) => Promise<ApiUser>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

/** Name of the marker cookie the API sets next to the session cookie on sign-in. */
const AUTH_MARK_COOKIE = 'auth_mark'

/**
 * Whether the browser might hold a session. The marker cookie is set on a
 * successful login and cleared on sign-out; without it the first page load of a
 * signed-out visitor would call /api/auth/me and log an expected 401 in the
 * console. Skipping the call keeps the console clean.
 */
function mightBeSignedIn(): boolean {
  if (typeof document === 'undefined') return true
  return document.cookie.split('; ').some((part) => part.startsWith(`${AUTH_MARK_COOKIE}=`))
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<ApiUser | null>(null)
  const [status, setStatus] = useState<AuthStatus>('loading')

  useEffect(() => {
    let alive = true
    if (!mightBeSignedIn()) {
      setUser(null)
      setStatus('anon')
      return () => {
        alive = false
      }
    }
    apiFetch<{ user: ApiUser }>('/api/auth/me')
      .then((res) => {
        if (!alive) return
        setUser(res.user)
        setStatus('authed')
      })
      .catch(() => {
        if (!alive) return
        setUser(null)
        setStatus('anon')
      })
    return () => {
      alive = false
    }
  }, [])

  const login = async (username: string, password: string) => {
    const res = await apiFetch<{ user: ApiUser }>('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    })
    setUser(res.user)
    setStatus('authed')
    return res.user
  }

  const logout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' })
    } catch {
      // Even when the call fails the session is gone for this tab.
    }
    setUser(null)
    setStatus('anon')
  }

  return <AuthContext.Provider value={{ user, status, login, logout }}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}