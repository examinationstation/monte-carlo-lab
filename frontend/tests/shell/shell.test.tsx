import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import App from '../../src/App'
import { VIEWS } from '../../src/views/registry'

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))))
  window.location.hash = ''
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const setHash = async (h: string) => {
  await act(async () => {
    window.location.hash = h
    await new Promise((r) => setTimeout(r, 20))
  })
}

test('registry lists the 10 views', () => {
  expect(VIEWS.map((v) => v.id)).toEqual([
    'simulate', 'distribution', 'compare', 'forecast', 'backtest',
    'optimiser', 'regime', 'convergence', 'history', 'console',
  ])
})

test('nav has a link per view; the current one is aria-current', async () => {
  render(<App />)
  const nav = screen.getByRole('navigation', { name: 'Views' })
  expect(within(nav).getAllByRole('link')).toHaveLength(10)
  expect(within(nav).getByRole('link', { name: 'Simulate' })).toHaveAttribute('aria-current', 'page')
  await screen.findByRole('button', { name: 'Run' }, { timeout: 15000 })
})

const activeView = () => document.querySelector('[data-view]')?.getAttribute('data-view')
const currentLink = () => screen.getByRole('navigation', { name: 'Views' }).querySelector('a[aria-current="page"]')?.textContent

test('hash route selects the view; back/forward works', async () => {
  window.location.hash = '#/backtest'
  render(<App />)
  await waitFor(() => expect(activeView()).toBe('backtest'))
  expect(currentLink()).toBe('Backtest')

  await setHash('#/regime')
  await waitFor(() => expect(activeView()).toBe('regime'))
  expect(currentLink()).toBe('Regime')

  await act(async () => {
    window.history.back()
    await new Promise((r) => setTimeout(r, 50))
  })
  await waitFor(() => expect(activeView()).toBe('backtest'))
})

test('unknown hash falls back to simulate', async () => {
  window.location.hash = '#/nonsense'
  render(<App />)
  expect(await screen.findByRole('button', { name: 'Run' }, { timeout: 15000 })).toBeInTheDocument()
})

test('nav select changes the hash', async () => {
  render(<App />)
  fireEvent.change(screen.getByLabelText('View'), { target: { value: 'history' } })
  await waitFor(() => expect(window.location.hash).toBe('#/history'))
  await waitFor(() => expect(activeView()).toBe('history'))
})

test('Alt+digit switches views; Alt+0 is the 10th', async () => {
  render(<App />)
  await screen.findByRole('button', { name: 'Run' }, { timeout: 15000 })
  fireEvent.keyDown(window, { key: '5', altKey: true })
  await waitFor(() => expect(activeView()).toBe('backtest'))
  fireEvent.keyDown(window, { key: '0', altKey: true })
  await waitFor(() => expect(activeView()).toBe('console'))
  expect(window.location.hash).toBe('#/console')
})

test('? opens the shortcut dialog, Escape closes it; ignored while typing', async () => {
  render(<App />)
  const run = await screen.findByRole('button', { name: 'Run' }, { timeout: 15000 })
  expect(run).toBeInTheDocument()
  const symbol = screen.getByLabelText('Symbol')
  fireEvent.keyDown(symbol, { key: '?' })
  expect(screen.queryByRole('dialog')).toBeNull()

  fireEvent.keyDown(window, { key: '?' })
  const dlg = screen.getByRole('dialog', { name: 'Keyboard shortcuts' })
  expect(within(dlg).getByText(/Ctrl\+Enter/)).toBeInTheDocument()
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('Ctrl+Enter still runs the simulation from the simulate view', async () => {
  render(<App />)
  await screen.findByRole('button', { name: 'Run' }, { timeout: 15000 })
  const f = fetch as unknown as ReturnType<typeof vi.fn>
  f.mockClear()
  fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true })
  await waitFor(() => expect(f.mock.calls.some((c) => String(c[0]).includes('/simulate'))).toBe(true))
})

test('theme toggle flips data-theme', async () => {
  render(<App />)
  const before = document.documentElement.getAttribute('data-theme')
  fireEvent.click(screen.getByRole('button', { name: 'Toggle theme' }))
  expect(document.documentElement.getAttribute('data-theme')).not.toBe(before)
  fireEvent.click(screen.getByRole('button', { name: 'Toggle theme' }))
  await screen.findByRole('button', { name: 'Run' }, { timeout: 15000 })
})
