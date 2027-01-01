// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Architecture } from './Architecture'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const stage = () => document.querySelector('.arch-stage')

describe('architecture page', () => {
  it('opens on phase 1 with the step tour beside the diagram', () => {
    render(
      <MemoryRouter initialEntries={['/architecture']}>
        <Architecture />
      </MemoryRouter>,
    )

    expect(screen.getByRole('heading', { name: 'Architecture' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Phase 1 — today' }).getAttribute('aria-selected')).toBe('true')
    // The diagram is inlined and the tour starts at step 1.
    expect(screen.getAllByText('Browser / PWA').length).toBeGreaterThan(0)
    expect(stage()?.getAttribute('data-hi')).toBe('1')
    // No "planned" pill on the built phase.
    expect(screen.queryByText('Planned, not built')).toBeNull()
  })

  it('switches tabs and highlights the block of the picked step', () => {
    render(
      <MemoryRouter initialEntries={['/architecture']}>
        <Architecture />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('tab', { name: 'Phase 3 — scale' }))
    expect(screen.getByRole('tab', { name: 'Phase 3 — scale' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getAllByText('Load balancer').length).toBeGreaterThan(0)
    // A planned phase says so beside the step list as well.
    expect(screen.getAllByText('Planned, not built').length).toBeGreaterThan(0)

    // Picking a step highlights block 4 and pauses the tour.
    fireEvent.click(screen.getByRole('button', { name: /App instances/ }))
    expect(stage()?.getAttribute('data-hi')).toBe('4')
    expect(stage()?.className).toContain('arch-paused')
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy()

    // Playing again lifts the pause.
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy()
    expect(stage()?.className).not.toContain('arch-paused')
  })

  it('walks the overall diagram through its four phases', () => {
    render(
      <MemoryRouter initialEntries={['/architecture']}>
        <Architecture />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('tab', { name: 'Overall' }))
    expect(screen.getByRole('tab', { name: 'Overall' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('button', { name: /Phase 4 — city platform/ })).toBeTruthy()
  })
})