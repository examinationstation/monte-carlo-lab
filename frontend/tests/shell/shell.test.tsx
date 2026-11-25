import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import App from '../../src/App'
import { useUiStore, readTheme } from '../../src/state/uiStore'
import { VIEWS, viewForShortcut, viewShortcut } from '../../src/views/registry'

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))))
  window.location.hash = '' // the real default view (Home)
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
const activeView = () => document.querySelector('[data-view]')?.getAttribute('data-view')
const currentLink = () => screen.getByRole('navigation', { name: 'Views' }).querySelector('a[aria-current="page"]')?.textContent

test('registry lists the 11 views in sidebar order, Home first', () => {
  expect(VIEWS.map((v) => v.id)).toEqual([
    'home', 'simulate', 'distribution', 'compare', 'convergence', 'regime',
    'forecast', 'backtest', 'optimiser', 'history', 'console',
  ])
  // every existing hash route is still a view id
  for (const id of ['simulate', 'distribution', 'compare', 'forecast', 'backtest', 'optimiser', 'regime', 'convergence', 'history', 'console']) {
    expect(VIEWS.some((v) => v.id === id)).toBe(true)
  }
})

test('Alt+digit map: same as before the redesign, 1..9 then 0', () => {
  const old = ['simulate', 'distribution', 'compare', 'forecast', 'backtest', 'optimiser', 'regime', 'convergence', 'history', 'console']
  old.forEach((id, i) => expect(viewForShortcut(String((i + 1) % 10))).toBe(id))
  expect(viewForShortcut('5')).toBe('backtest')
  expect(viewForShortcut('0')).toBe('console')
  expect(viewForShortcut('x')).toBeNull()
  expect(viewShortcut('console')).toBe('0')
  expect(viewShortcut('home')).toBeNull()
})

test('nav is grouped, has a link per view, and the current one is aria-current', async () => {
  render(<App />)
  const nav = screen.getByRole('navigation', { name: 'Views' })
  expect(within(nav).getAllByRole('link')).toHaveLength(11)
  expect(within(nav).getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page')
  for (const g of ['Overview', 'Simulate', 'Predict', 'Strategy', 'Workspace']) expect(within(nav).getByText(g)).toBeInTheDocument()
  await screen.findByTestId('home-root', {}, { timeout: 15000 })
})

test('default view is Home', async () => {
  render(<App />)
  await waitFor(() => expect(activeView()).toBe('home'))
})

test('hash route selects the view; back/forward works', async () => {
  window.location.hash = '#/backtest'
  render(<App />)
  await waitFor(() => expect(activeView()).toBe('backtest'))
  expect(currentLink()).toBe('Backtest Studio')

  await setHash('#/regime')
  await waitFor(() => expect(activeView()).toBe('regime'))
  expect(currentLink()).toBe('Regime')

  await act(async () => {
    window.history.back()
    await new Promise((r) => setTimeout(r, 50))
  })
  await waitFor(() => expect(activeView()).toBe('backtest'))
})

test('every old hash route still opens its view', async () => {
  render(<App />)
  for (const id of ['distribution', 'compare', 'forecast', 'optimiser', 'convergence', 'history', 'console', 'simulate']) {
    await setHash(`#/${id}`)
    await waitFor(() => expect(activeView()).toBe(id))
  }
}, 30000)

test('unknown hash falls back to Home', async () => {
  window.location.hash = '#/nonsense'
  render(<App />)
  expect(await screen.findByTestId('home-root', {}, { timeout: 15000 })).toBeInTheDocument()
  expect(activeView()).toBe('home')
})

test('clicking a nav link changes the hash and the view', async () => {
  render(<App />)
  const nav = screen.getByRole('navigation', { name: 'Views' })
  fireEvent.click(within(nav).getByRole('link', { name: 'Run History' }))
  await waitFor(() => expect(window.location.hash).toBe('#/history'))
  await waitFor(() => expect(activeView()).toBe('history'))
})

test('Alt+digit keeps the pre-redesign mapping (Alt+4 forecast, Alt+5 backtest, Alt+0 console)', async () => {
  render(<App />)
  await screen.findByTestId('home-root', {}, { timeout: 15000 })
  fireEvent.keyDown(window, { key: '4', altKey: true })
  await waitFor(() => expect(activeView()).toBe('forecast'))
  fireEvent.keyDown(window, { key: '5', altKey: true })
  await waitFor(() => expect(activeView()).toBe('backtest'))
  fireEvent.keyDown(window, { key: '0', altKey: true })
  await waitFor(() => expect(activeView()).toBe('console'))
  expect(window.location.hash).toBe('#/console')
})

test('? opens the shortcut dialog, Escape closes it; ignored while typing', async () => {
  render(<App />)
  await screen.findByTestId('home-root', {}, { timeout: 15000 })
  const ticker = screen.getByLabelText('Ticker')
  fireEvent.keyDown(ticker, { key: '?' })
  expect(screen.queryByRole('dialog')).toBeNull()

  fireEvent.keyDown(window, { key: '?' })
  const dlg = screen.getByRole('dialog', { name: 'Keyboard shortcuts' })
  expect(within(dlg).getByText(/Ctrl\+Enter/)).toBeInTheDocument()
  expect(within(dlg).getByText('Ctrl+K')).toBeInTheDocument()
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('Ctrl+Enter still runs the simulation from the Path Fan view', async () => {
  window.location.hash = '#/simulate'
  render(<App />)
  await screen.findByRole('button', { name: 'Run' }, { timeout: 15000 })
  const f = fetch as unknown as ReturnType<typeof vi.fn>
  f.mockClear()
  fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true })
  await waitFor(() => expect(f.mock.calls.some((c) => String(c[0]).includes('/simulate'))).toBe(true))
})

test('theme toggle flips data-theme, persists it and charts can re-theme (attribute changes)', async () => {
  render(<App />)
  const before = document.documentElement.getAttribute('data-theme')
  fireEvent.click(screen.getByRole('button', { name: 'Toggle theme' }))
  const after = document.documentElement.getAttribute('data-theme')
  expect(after).not.toBe(before)
  expect(localStorage.getItem('omega-theme')).toBe(after)
  expect(useUiStore.getState().theme).toBe(after)
  fireEvent.click(screen.getByRole('button', { name: 'Toggle theme' }))
  expect(document.documentElement.getAttribute('data-theme')).toBe(before)
  await screen.findByTestId('home-root', {}, { timeout: 15000 })
})

test('first visit follows prefers-color-scheme; a saved choice wins', () => {
  localStorage.removeItem('omega-theme')
  const mm = (light: boolean) => vi.fn((q: string) => ({ matches: light && q.includes('light'), media: q, addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal('matchMedia', mm(true))
  expect(readTheme()).toBe('light')
  vi.stubGlobal('matchMedia', mm(false))
  expect(readTheme()).toBe('dark')
  localStorage.setItem('omega-theme', 'light')
  expect(readTheme()).toBe('light')
  localStorage.removeItem('omega-theme')
})

test('Ctrl+K opens the command palette: filter, Enter jumps to the view, Escape closes', async () => {
  render(<App />)
  await screen.findByTestId('home-root', {}, { timeout: 15000 })
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
  const dlg = await screen.findByRole('dialog', { name: 'Command palette' })
  const box = within(dlg).getByRole('combobox', { name: 'Search commands' })
  expect(within(dlg).getAllByRole('option').length).toBeGreaterThan(11)
  fireEvent.change(box, { target: { value: 'optim' } })
  expect(within(dlg).getAllByRole('option')).toHaveLength(1)
  fireEvent.keyDown(box, { key: 'Enter' })
  await waitFor(() => expect(activeView()).toBe('optimiser'))
  expect(screen.queryByRole('dialog')).toBeNull()

  fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
  await screen.findByRole('dialog', { name: 'Command palette' })
  fireEvent.keyDown(window, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

test('palette can switch the theme', async () => {
  render(<App />)
  const before = document.documentElement.getAttribute('data-theme')
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
  const dlg = await screen.findByRole('dialog', { name: 'Command palette' })
  fireEvent.click(within(dlg).getByRole('option', { name: /Switch to the (light|dark) theme/ }))
  await waitFor(() => expect(document.documentElement.getAttribute('data-theme')).not.toBe(before))
  fireEvent.click(screen.getByRole('button', { name: 'Toggle theme' })) // restore
})

test('the top-bar ticker picker sets the shared symbol (Enter commits) and remembers it as recent', async () => {
  const { useSimStore } = await import('../../src/state/simStore')
  render(<App />)
  const ticker = screen.getByLabelText('Ticker')
  fireEvent.focus(ticker)
  fireEvent.change(ticker, { target: { value: 'msft' } })
  fireEvent.keyDown(ticker, { key: 'Enter' })
  expect(useSimStore.getState().symbol).toBe('MSFT')
  expect(useUiStore.getState().recentSymbols[0]).toBe('MSFT')
  useSimStore.getState().setSymbol('SPY')
})

test('under 768 px the sidebar is an inert drawer until the menu button opens it', async () => {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width: 767px'), media: q, addEventListener() {}, removeEventListener() {} }))
  render(<App />)
  const side = document.getElementById('app-sidebar')!
  expect(side.hasAttribute('inert')).toBe(true)
  expect(side).toHaveAttribute('data-drawer', 'closed')
  fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }))
  await waitFor(() => expect(side).toHaveAttribute('data-drawer', 'open'))
  expect(side.hasAttribute('inert')).toBe(false)
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Views' })).getByRole('link', { name: 'Console' }))
  await waitFor(() => expect(side).toHaveAttribute('data-drawer', 'closed'))
})

test('no dialog is open on arrival; navigating closes an open palette; held Ctrl+K does not toggle', async () => {
  window.location.hash = '#/console'
  render(<App />)
  await waitFor(() => expect(activeView()).toBe('console'))
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
  await screen.findByRole('dialog', { name: 'Command palette' })
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true, repeat: true })
  expect(screen.getByRole('dialog', { name: 'Command palette' })).toBeInTheDocument()
  await setHash('#/home')
  await waitFor(() => expect(activeView()).toBe('home'))
  expect(screen.queryByRole('dialog')).toBeNull()
  // Ctrl+Alt+K (AltGr on some keyboards) and a bare k never open it
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true, altKey: true })
  fireEvent.keyDown(window, { key: 'k' })
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('Escape closes a dialog exactly once (Dialog owns it)', async () => {
  render(<App />)
  fireEvent.keyDown(window, { key: '?' })
  expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument()
  const input = screen.getByRole('button', { name: 'Close' })
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('Wave 9 shell: one backdrop canvas, a scroll-progress bar, one sliding nav pill on the active link, and a compact-able top bar', async () => {
  render(<App />)
  await screen.findByTestId('home-root', {}, { timeout: 15000 })
  expect(screen.getAllByTestId('backdrop')).toHaveLength(1)
  expect(screen.getByTestId('backdrop')).toHaveAttribute('aria-hidden', 'true')
  expect(screen.getByTestId('scroll-progress')).toHaveAttribute('aria-hidden', 'true')
  const nav = screen.getByRole('navigation', { name: 'Views' })
  const pills = nav.querySelectorAll('[data-testid="nav-pill"]')
  expect(pills).toHaveLength(1)
  expect(pills[0].closest('a')).toHaveAttribute('aria-current', 'page')
  expect(screen.getByTestId('top-bar')).toHaveAttribute('data-compact', 'false')
  // the pill moves with the route
  await setHash('#/regime')
  await waitFor(() => expect(nav.querySelectorAll('[data-testid="nav-pill"]')).toHaveLength(1))
  expect(nav.querySelector('[data-testid="nav-pill"]')!.closest('a')).toHaveTextContent('Regime')
})
