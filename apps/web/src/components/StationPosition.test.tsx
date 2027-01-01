// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { StationPosition } from './StationPosition'

afterEach(() => {
  cleanup()
})

describe('StationPosition', () => {
  it('draws one strip per line of an interchange station, with the km position', () => {
    render(<StationPosition stationId="sitabuldi" now={new Date('2026-12-31T08:00:00.000Z')} />)
    // Sitabuldi is on both lines, so both strips appear with their names.
    expect(screen.getByText('Orange Line')).toBeTruthy()
    expect(screen.getByText('Aqua Line')).toBeTruthy()
    // The km caption names the station's position on each line.
    expect(screen.getByText(/12.0 km from/)).toBeTruthy()
    // One svg per line, each an image with an accessible summary.
    const strips = screen.getAllByRole('img')
    expect(strips.length).toBe(2)
    for (const strip of strips) expect(strip.getAttribute('aria-label')).toMatch(/trains running/)
  })

  it('renders a single strip for a single-line station', () => {
    render(<StationPosition stationId="khapri" now={new Date('2026-12-31T08:00:00.000Z')} />)
    expect(screen.getAllByRole('img').length).toBe(1)
    expect(screen.queryByText('Aqua Line')).toBeNull()
  })
})