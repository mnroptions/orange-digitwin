// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { SkipLink } from './SkipLink'

afterEach(cleanup)

describe('skip link', () => {
  it('links to #main with the skip-link class and the accessible text', () => {
    const { container } = render(<SkipLink />)
    const link = container.querySelector('a') as HTMLAnchorElement
    expect(link.getAttribute('href')).toBe('#main')
    expect(link.className).toContain('skip-link')
    expect(link.textContent).toBe('Skip to main content')
  })
})