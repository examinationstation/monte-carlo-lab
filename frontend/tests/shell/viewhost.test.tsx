import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, test, vi } from 'vitest'

vi.mock('../../src/views/distribution/index', () => ({
  default: function Counter() {
    const [n, setN] = useState(0)
    return <button onClick={() => setN(n + 1)}>count {n}</button>
  },
}))

import { ViewHost } from '../../src/views/registry'

afterEach(cleanup)

test('visited views stay mounted, state survives a round trip, hidden views are inert', async () => {
  const resize = vi.fn()
  window.addEventListener('resize', resize)
  const { container, rerender } = render(<ViewHost id="distribution" />)
  fireEvent.click(await screen.findByRole('button', { name: 'count 0' }))
  expect(screen.getByRole('button', { name: 'count 1' })).toBeInTheDocument()

  rerender(<ViewHost id="history" />)
  const hidden = container.querySelector('[data-hidden-view="distribution"]') as HTMLElement
  expect(hidden).not.toBeNull()
  expect(hidden.hidden).toBe(true)
  expect(hidden).toHaveAttribute('aria-hidden', 'true')
  expect(hidden.hasAttribute('inert')).toBe(true)
  expect(container.querySelector('[data-view]')?.getAttribute('data-view')).toBe('history')

  resize.mockClear()
  rerender(<ViewHost id="distribution" />)
  expect(container.querySelector('[data-view]')?.getAttribute('data-view')).toBe('distribution')
  expect(screen.getByRole('button', { name: 'count 1' })).toBeInTheDocument()
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50))
  })
  expect(resize).toHaveBeenCalled()
  window.removeEventListener('resize', resize)
})
