// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { UPDATE_EVENT } from '../../pwa'
import { UpdateNotice } from './UpdateNotice'

afterEach(cleanup)

describe('update notice', () => {
  it('stays hidden until a new version is ready', () => {
    render(<UpdateNotice />)
    expect(screen.queryByText('A new version of Orange DigiTwin is ready.')).toBeNull()
  })

  it('appears when the app announces a new version', () => {
    const { rerender } = render(<UpdateNotice />)
    rerender(<UpdateNotice />)
    fireEvent(window, new Event(UPDATE_EVENT))
    expect(screen.getByText('A new version of Orange DigiTwin is ready.')).toBeTruthy()
  })

  it('hides when the operator picks Later', () => {
    render(<UpdateNotice />)
    fireEvent(window, new Event(UPDATE_EVENT))
    fireEvent.click(screen.getByRole('button', { name: 'Later' }))
    expect(screen.queryByText('A new version of Orange DigiTwin is ready.')).toBeNull()
  })

  it('hides when the operator picks Reload', () => {
    render(<UpdateNotice />)
    fireEvent(window, new Event(UPDATE_EVENT))
    // applyUpdate is a no-op in jsdom: no service worker exists.
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
    expect(screen.queryByText('A new version of Orange DigiTwin is ready.')).toBeNull()
  })
})