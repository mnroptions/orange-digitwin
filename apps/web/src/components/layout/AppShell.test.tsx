// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../../auth'
import { ColorModeProvider } from '../../colormode'
import { AppShell } from './AppShell'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('app shell navigation', () => {
  it('shows the navigation links for a signed-in operator', async () => {
    // The session marker cookie: without it the provider skips /api/auth/me.
    document.cookie = 'auth_mark=1; path=/'
    vi.stubGlobal('fetch', (path: string) => {
      if (path === '/api/auth/me') {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ user: { username: 'demoadmin', role: 'operator' } }),
        })
      }
      if (path === '/api/wallet') {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ balance: 500, entries: [] }),
        })
      }
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) })
    })
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    })
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/dashboard']}>
          <AuthProvider>
            <ColorModeProvider>
              <Routes>
                <Route element={<AppShell />}>
                  <Route path="/dashboard" element={<div>Dashboard placeholder</div>} />
                </Route>
              </Routes>
            </ColorModeProvider>
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    // The desktop sidebar and the phone bottom bar both render, so each bar
    // link appears twice; the remaining pages live behind the More menu.
    for (const label of ['Dashboard', 'Map', 'Stations', 'Tickets']) {
      const links = await screen.findAllByRole('link', { name: label })
      expect(links.length).toBeGreaterThanOrEqual(2)
    }
    fireEvent.click(screen.getByRole('button', { name: 'More menu' }))
    for (const label of ['Flow', 'Alerts', 'Settings', 'Revenue']) {
      const links = await screen.findAllByRole('link', { name: label })
      expect(links.length).toBeGreaterThanOrEqual(1)
    }
    const signOut = await screen.findAllByRole('button', { name: 'Sign out' })
    expect(signOut.length).toBeGreaterThanOrEqual(1)
    expect(await screen.findByText('demoadmin')).toBeTruthy()
    expect(await screen.findByText('Dashboard placeholder')).toBeTruthy()
  })
})