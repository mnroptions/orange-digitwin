// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { About } from './About'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('about page', () => {
  it('names the two real organisations and their logos', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({ error: 'Not found' }) }))
    render(
      <MemoryRouter initialEntries={['/about']}>
        <About />
      </MemoryRouter>,
    )

    expect(screen.getByAltText('Logo of Maha Metro Nagpur')).toBeTruthy()
    expect(screen.getByAltText('Logo of Nagpur Municipal Corporation')).toBeTruthy()
    expect(screen.getByText('Maha Metro Nagpur')).toBeTruthy()
    expect(screen.getByText('Nagpur Municipal Corporation')).toBeTruthy()
    // The licences are named, and the disclaimer is present.
    expect(screen.getAllByText(/ODbL 1\.0/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/CC BY-SA 4\.0/).length).toBeGreaterThan(0)
    expect(screen.getByText(/no\s*connection with these organisations is claimed/i)).toBeTruthy()
    expect(screen.getByText('Simulation. Not an official service of Maha Metro or the city.')).toBeTruthy()
  })
})