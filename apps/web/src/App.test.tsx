// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from './auth'
import App from './App'

// Vitest runs without globals, so the library cannot auto-cleanup; do it explicitly.
afterEach(cleanup)

describe('app routes', () => {
  it('the landing route shows the brand, the simulated badge, the OSM credit and the exact footer', () => {
    // The live numbers band fetches stations and alerts; answer with empty payloads.
    vi.stubGlobal('fetch', () =>
      Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ stations: [], alerts: [] }) }),
    )
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    })
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <MemoryRouter initialEntries={['/']}>
            <App />
          </MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>,
    )
    expect(screen.getByText('Orange DigiTwin')).toBeTruthy()
    expect(screen.getByText('Simulated data')).toBeTruthy()
    const link = screen.getByText('© OpenStreetMap contributors') as HTMLAnchorElement
    expect(link.getAttribute('href')).toBe('https://www.openstreetmap.org/copyright')
    const footer = container.querySelector('footer')
    expect(footer?.textContent).toContain('Simulation. Not an official service of Maha Metro or the city.')
  })

  it('an unknown route shows the not-found page', () => {
    render(
      <MemoryRouter initialEntries={['/definitely-not-a-page']}>
        <App />
      </MemoryRouter>,
    )
    expect(screen.getByText('Page not found')).toBeTruthy()
  })
})