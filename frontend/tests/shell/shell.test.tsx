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
/** Text of the highlighted top level nav item (Home and Gallery are links, every other view lights its group). */
const currentItem = () => screen.getByRole('navigation', { name: 'Views' }).querySelector('[data-active="true"]')?.textContent?.trim()

test('registry lists the 13 views in navigation order, Home first, the intro second, Gallery in Workspace', () => {
  expect(VIEWS.map((v) => v.id)).toEqual([
    'home', 'intro', 'simulate', 'distribution', 'compare', 'convergence', 'regime',
    'forecast', 'backtest', 'optimiser', 'gallery', 'history', 'console',
  ])
  expect(VIEWS.find((v) => v.id === 'intro')).toMatchObject({ label: 'Welcome', title: 'Welcome to the lab', group: 'Overview' })
  expect(viewShortcut('intro')).toBeNull()
  expect(VIEWS.find((v) => v.id === 'gallery')).toMatchObject({ label: 'Gallery', group: 'Workspace' })
  expect(viewShortcut('gallery')).toBeNull() // no Alt digit, and every other digit is unchanged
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

test('the top bar has no sidebar: Home and Gallery links, four group dropdowns, current one highlighted', async () => {
  render(<App />)
  const nav = screen.getByRole('navigation', { name: 'Views' })
  expect(document.getElementById('app-sidebar')).toBeNull()
  expect(within(nav).getAllByRole('link').map((l) => l.textContent?.trim())).toEqual(['Dashboard', 'Gallery'])
  expect(within(nav).getByRole('link', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page')
  for (const g of ['Simulate', 'Predict', 'Strategy', 'Workspace']) {
    const b = within(nav).getByRole('button', { name: g })
    expect(b).toHaveAttribute('aria-expanded', 'false')
    expect(b).toHaveAttribute('aria-haspopup')
  }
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
  expect(currentItem()).toBe('Strategy')

  await setHash('#/regime')
  await waitFor(() => expect(activeView()).toBe('regime'))
  expect(currentItem()).toBe('Simulate')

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

test('choosing a card in a dropdown changes the hash and the view and closes the menu', async () => {
  render(<App />)
  const nav = screen.getByRole('navigation', { name: 'Views' })
  fireEvent.click(within(nav).getByRole('button', { name: 'Workspace' }))
  const menu = await screen.findByTestId('mega-menu')
  fireEvent.click(within(menu).getByRole('link', { name: /Run History/ }))
  await waitFor(() => expect(window.location.hash).toBe('#/history'))
  await waitFor(() => expect(activeView()).toBe('history'))
  await waitFor(() => expect(screen.queryByTestId('mega-menu')).toBeNull())
  expect(currentItem()).toBe('Workspace')
  fireEvent.click(within(nav).getByRole('link', { name: 'Gallery' }))
  await waitFor(() => expect(activeView()).toBe('gallery'))
  expect(currentItem()).toBe('Gallery')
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
  const ticker = screen.getByLabelText('Search symbol')
  fireEvent.keyDown(ticker, { key: '?' })
  expect(screen.queryByRole('dialog')).toBeNull()

  fireEvent.keyDown(window, { key: '?' })
  const dlg = screen.getByRole('dialog', { name: 'Keyboard shortcuts' })
  expect(within(dlg).getByText('Alt+1 to Alt+0')).toBeInTheDocument()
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
  const ticker = screen.getByLabelText('Search symbol')
  fireEvent.focus(ticker)
  fireEvent.change(ticker, { target: { value: 'msft' } })
  fireEvent.keyDown(ticker, { key: 'Enter' })
  expect(useSimStore.getState().symbol).toBe('MSFT')
  expect(useUiStore.getState().recentSymbols[0]).toBe('MSFT')
  useSimStore.getState().setSymbol('SPY')
})

test('under 900 px a menu button opens a full screen sheet from the top; groups are accordions; a link closes it', async () => {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width: 899px'), media: q, addEventListener() {}, removeEventListener() {} }))
  render(<App />)
  expect(screen.queryByRole('navigation', { name: 'Views' })).toBeNull() // the desktop bar nav is gone
  const open = screen.getByRole('button', { name: 'Open menu' })
  expect(open).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(open)
  const sheet = await screen.findByTestId('mobile-sheet')
  expect(sheet).toHaveAttribute('role', 'dialog')
  expect(sheet.className).toContain('inset-0') // full screen, not a side drawer
  expect(sheet.className).not.toMatch(/left-0|right-0|w-72/)
  const nav = within(sheet).getByRole('navigation', { name: 'Views' })
  const strategy = within(nav).getByRole('button', { name: /Strategy/ })
  expect(strategy).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(strategy)
  expect(strategy).toHaveAttribute('aria-expanded', 'true')
  fireEvent.click(within(nav).getByRole('link', { name: /Optimiser/ }))
  await waitFor(() => expect(screen.queryByTestId('mobile-sheet')).toBeNull())
  await waitFor(() => expect(window.location.hash).toBe('#/optimiser'))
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

test('Plain shell: no backdrop canvas, no scroll progress line, one accent pill on the active item, a fixed bar, a toast host, the disclaimer footer', async () => {
  render(<App />)
  await screen.findByTestId('home-root', {}, { timeout: 15000 })
  expect(screen.queryByTestId('backdrop')).toBeNull()
  expect(document.querySelector('.app-bg')).toBeNull()
  const bar = screen.getByTestId('top-bar')
  expect(within(bar).queryByTestId('scroll-progress')).toBeNull()
  expect(screen.getByRole('contentinfo')).toHaveTextContent('Research and education tool. Not investment advice.')
  const nav = screen.getByRole('navigation', { name: 'Views' })
  const pills = nav.querySelectorAll('[data-testid="nav-pill"]')
  expect(pills).toHaveLength(1)
  expect(pills[0].closest('a')).toHaveAttribute('aria-current', 'page')
  expect(bar).toHaveClass('h-14')
  expect(screen.getByTestId('toast-host')).toBeInTheDocument()
  // the pill moves with the route: Regime lives in the Simulate group
  await setHash('#/regime')
  await waitFor(() => expect(nav.querySelectorAll('[data-testid="nav-pill"]')).toHaveLength(1))
  expect(nav.querySelector('[data-testid="nav-pill"]')!.closest('button')).toHaveTextContent('Simulate')
})

test('every view has an eyebrow with its group above the h1', async () => {
  window.location.hash = '#/forecast'
  render(<App />)
  await waitFor(() => expect(activeView()).toBe('forecast'))
  const eb = await screen.findByTestId('page-eyebrow', {}, { timeout: 15000 })
  expect(eb).toHaveTextContent('Predict')
  expect(eb.compareDocumentPosition(screen.getByRole('heading', { level: 1, name: 'Forecast Lab' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})
