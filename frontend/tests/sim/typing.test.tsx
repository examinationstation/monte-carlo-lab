/** Fix round: typing in the drift field moves the slider before blur; a pointer hover is not announced. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('plotly.js-dist-min', () => {
  const api = { react: vi.fn(() => Promise.resolve()), restyle: vi.fn(() => Promise.resolve()), purge: vi.fn(), downloadImage: vi.fn(), Plots: { resize: vi.fn() } }
  return { default: api, ...api }
})

import App from '../../src/App'
import { initialSimState, useSimStore } from '../../src/state/simStore'
import { ENGINE_LIST, fixture, json, openAdvanced } from './helpers'

beforeEach(() => {
  window.location.hash = '#/simulate'
  useSimStore.setState({ ...initialSimState })
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    if (url.startsWith('/api/engines')) return json(ENGINE_LIST)
    if (url.startsWith('/api/symbols')) return json([])
    return json(fixture({ params: { mu: 0.0006, sigma: 0.01 } }))
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('typing in the drift field moves the range value before blur', async () => {
  useSimStore.getState().setAutoUpdate(false)
  render(<App />)
  openAdvanced()
  await screen.findByRole('option', { name: 'Heston Stochastic Volatility' })
  fireEvent.click(screen.getByRole('button', { name: 'Run' }))
  await screen.findAllByTestId('stat-card')
  await waitFor(() => expect(screen.getByRole('spinbutton', { name: 'Drift' })).toBeEnabled())
  const field = screen.getByRole('spinbutton', { name: 'Drift' })
  const range = screen.getByRole('slider', { name: 'Drift' }) as HTMLInputElement
  fireEvent.focus(field)
  fireEvent.change(field, { target: { value: '12' } })
  fireEvent.keyUp(field, { key: '2' })
  expect(range.value).toBe('12')
  expect((screen.getByRole('spinbutton', { name: 'Drift' }) as HTMLInputElement).value).toBe('12')
})
