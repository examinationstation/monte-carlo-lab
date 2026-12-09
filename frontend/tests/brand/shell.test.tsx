import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Tag } from 'lucide-react'
import App from '../../src/App'
import { GLOBAL_SYMBOL_ID, ShortcutHelp, TopBar, type PaletteItem } from '../../src/components'
import { useSimStore } from '../../src/state/simStore'

const resp = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))

beforeEach(() => {
  window.location.hash = '#/home'
  vi.stubGlobal('fetch', vi.fn((url: string) => (String(url).includes('/symbols') ? resp(200, [{ symbol: 'MSFT', name: 'Microsoft Corp', asset_class: 'equity' }]) : Promise.reject(new TypeError('offline')))))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  useSimStore.getState().setSymbol('SPY')
})

const run = vi.fn()
const commands: PaletteItem[] = [
  { id: 'go-forecast', group: 'Go to', label: 'Forecast Lab', icon: Tag, keywords: 'predict', hint: 'Alt 4', run },
]
const props = { current: 'home' as const, onHelp: vi.fn(), onPalette: vi.fn(), symbol: 'SPY', onSymbol: vi.fn(), commands }

test('the command field is one combobox named Search symbol with the shared id and no separate SYMBOL box or Ctrl K button', () => {
  render(<TopBar {...props} />)
  const field = screen.getByTestId('command-field')
  const input = within(field).getByRole('combobox', { name: 'Search symbol' })
  expect(input.id).toBe(GLOBAL_SYMBOL_ID)
  expect(screen.queryByLabelText('Ticker')).toBeNull()
  expect(screen.getAllByRole('combobox')).toHaveLength(1)
})

test('free text plus Enter sets the symbol (uppercased)', () => {
  const onSymbol = vi.fn()
  render(<TopBar {...props} onSymbol={onSymbol} />)
  const input = screen.getByRole('combobox', { name: 'Search symbol' })
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: 'tsla' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(onSymbol).toHaveBeenCalledWith('TSLA')
})

test('a ticker match is listed first and picking it sets the symbol', async () => {
  const onSymbol = vi.fn()
  render(<TopBar {...props} onSymbol={onSymbol} />)
  const input = screen.getByRole('combobox', { name: 'Search symbol' })
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: 'msf' } })
  const opt = await screen.findByRole('option', { name: /MSFT/ }, { timeout: 3000 })
  const all = screen.getAllByRole('option')
  expect(all[0]).toBe(opt)
  fireEvent.click(opt)
  expect(onSymbol).toHaveBeenCalledWith('MSFT')
})

test('typing a command name lists it after the tickers and Enter on it runs it, keyboard only', async () => {
  run.mockClear()
  render(<TopBar {...props} />)
  const input = screen.getByRole('combobox', { name: 'Search symbol' })
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: 'forecast' } })
  await screen.findByRole('option', { name: /Forecast Lab/ })
  fireEvent.keyDown(input, { key: 'ArrowDown' })
  expect(input).toHaveAttribute('aria-activedescendant')
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(run).toHaveBeenCalledTimes(1)
})

test('"All commands" opens the full palette', async () => {
  const onPalette = vi.fn()
  render(<TopBar {...props} onPalette={onPalette} />)
  const input = screen.getByRole('combobox', { name: 'Search symbol' })
  fireEvent.focus(input)
  fireEvent.click(screen.getByRole('option', { name: /All commands/ }))
  expect(onPalette).toHaveBeenCalled()
})

test('every top bar control carries a 44 px hit area class and the mobile palette button keeps its name', () => {
  render(<TopBar {...props} />)
  const header = screen.getByTestId('top-bar')
  expect(header.querySelector('[class*="min-h-11"]')).not.toBeNull()
  expect(header.querySelector('[class*="[&_button]:min-h-11"]')).not.toBeNull()
  expect(header.querySelector('[class*="[&_button]:min-w-11"]')).not.toBeNull()
  expect(screen.getByRole('button', { name: 'Search commands' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Dashboard' }).className).toContain('h-11')
})

test('the wordmark is the mark plus "Omega Lab" in a light tracked style', () => {
  render(<TopBar {...props} />)
  const word = screen.getAllByText('Omega Lab')[0]
  expect(word.className).toContain('font-light')
  expect(word.className).toContain('tracking-')
  expect(screen.getAllByTestId('brand-mark')[0]).toHaveAttribute('aria-hidden', 'true')
})

test('API status is in the footer, not the top bar, and an offline API shows the api-offline notice', async () => {
  render(<App />)
  await screen.findByTestId('home-root', {}, { timeout: 15000 })
  const health = screen.getByTestId('api-health')
  expect(health.closest('footer')).not.toBeNull()
  expect(screen.getByTestId('top-bar').contains(health)).toBe(false)
  expect(screen.getByRole('contentinfo')).toHaveTextContent('Research and education tool. Not investment advice.')
  await waitFor(() => expect(screen.getByTestId('api-offline')).toBeInTheDocument())
  expect(screen.getByTestId('api-offline').closest('main')).not.toBeNull()
})

test('Ctrl+K opens the full palette when the field is not on screen (jsdom has no layout)', async () => {
  render(<App />)
  await screen.findByTestId('home-root', {}, { timeout: 15000 })
  await act(async () => {
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
  })
  expect(await screen.findByRole('dialog', { name: 'Command palette' })).toBeInTheDocument()
})

test('Ctrl+K focuses the command field when it is visible', async () => {
  render(<App />)
  await screen.findByTestId('home-root', {}, { timeout: 15000 })
  const input = document.getElementById(GLOBAL_SYMBOL_ID) as HTMLInputElement
  vi.spyOn(input, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
  expect(document.activeElement).toBe(input)
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('shortcut help lists the registry grouped, with the general group first', () => {
  render(<ShortcutHelp onClose={() => {}} />)
  const general = screen.getByTestId('shortcut-group-general')
  expect(within(general).getByText('Ctrl+K')).toBeInTheDocument()
  expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument()
})

test('index.html carries the description, Open Graph, Twitter, theme colour and icon tags', () => {
  const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8')
  for (const needle of [
    'name="description"', 'property="og:title"', 'property="og:description"', 'property="og:image" content="/og-image.png"',
    'property="og:type"', 'name="twitter:card" content="summary_large_image"', 'prefers-color-scheme: light', 'prefers-color-scheme: dark',
    'rel="apple-touch-icon"', '/favicon.svg', '/favicon-32.png', "localStorage.getItem('omega-theme')",
  ]) expect(html, needle).toContain(needle)
  const og = readFileSync(resolve(__dirname, '../../public/og-image.svg'), 'utf8')
  expect(og).toContain('Simulate thousands')
  expect(og).not.toMatch(/\$|%|<text[^>]*>\s*\d/) // no prices or statistics
})

test('Ctrl/Meta+Enter in the command field is not swallowed (the global run shortcut needs it), plain Enter still is', () => {
  const onSymbol = vi.fn()
  render(<TopBar {...props} onSymbol={onSymbol} />)
  const input = screen.getByRole('combobox', { name: 'Search symbol' })
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: 'aapl' } })
  expect(fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true })).toBe(true) // not default-prevented
  expect(fireEvent.keyDown(input, { key: 'Enter', metaKey: true })).toBe(true)
  expect(onSymbol).not.toHaveBeenCalled()
  expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(false)
  expect(onSymbol).toHaveBeenCalledWith('AAPL')
})

test('the brand home link is at least 44 px wide and tall by class', () => {
  render(<TopBar {...props} />)
  const link = screen.getByRole('link', { name: /home$/ })
  expect(link.className).toContain('min-w-11')
  expect(link.className).toContain('min-h-11')
})
