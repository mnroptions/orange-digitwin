// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../auth'
import { Login } from './Login'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function stubApi() {
  vi.stubGlobal('fetch', (path: string) => {
    if (path === '/api/auth/me') {
      return Promise.resolve({ ok: false, status: 401, json: () => Promise.resolve({ error: 'Sign in required' }) })
    }
    if (path === '/api/auth/login') {
      return Promise.resolve({ ok: false, status: 401, json: () => Promise.resolve({ error: 'Wrong username or password' }) })
    }
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) })
  })
}

describe('login page', () => {
  it('the demo buttons fill the fields, and a failed sign-in shows a helpful error', async () => {
    stubApi()
    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthProvider>
          <Login />
        </AuthProvider>
      </MemoryRouter>,
    )

    // Passenger demo account fills both fields.
    fireEvent.click(screen.getByRole('button', { name: 'Passenger' }))
    const username = screen.getByLabelText('Username') as HTMLInputElement
    const password = screen.getByLabelText('Password') as HTMLInputElement
    expect(username.value).toBe('demouser')
    expect(password.value).toBe('demouser')

    // Submitting fails with the API message.
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('Wrong username or password')
  })

  it('shows the simulated-data badge and the exact footer', () => {
    stubApi()
    const { container } = render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthProvider>
          <Login />
        </AuthProvider>
      </MemoryRouter>,
    )
    expect(screen.getByText('Simulated data')).toBeTruthy()
    const footer = container.querySelector('footer')
    expect(footer?.textContent).toContain('Simulation. Not an official service of Maha Metro or the city.')
  })
})