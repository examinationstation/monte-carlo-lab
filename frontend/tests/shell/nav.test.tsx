import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { TopBar, HOVER_OPEN_MS, MENU_GROUPS, activeNavItem } from '../../src/components'
import { GROUP_INFO, VIEWS, viewShortcut } from '../../src/views/meta'

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const props = { current: 'home' as const, onHelp: vi.fn(), onPalette: vi.fn(), symbol: 'SPY', onSymbol: vi.fn() }
const bar = () => within(screen.getByRole('navigation', { name: 'Views' }))
const trigger = (g: string) => bar().getByRole('button', { name: g })

test('activeNavItem: Home and Gallery are direct items, every other view lights its group', () => {
  expect(activeNavItem('home')).toBe('home')
  expect(activeNavItem('gallery')).toBe('gallery')
  expect(activeNavItem('simulate')).toBe('Simulate')
  expect(activeNavItem('regime')).toBe('Simulate')
  expect(activeNavItem('forecast')).toBe('Predict')
  expect(activeNavItem('optimiser')).toBe('Strategy')
  expect(activeNavItem('history')).toBe('Workspace')
})

test('click opens a mega menu and toggles it; aria-expanded and aria-controls follow; the panel is a portal on body', () => {
  render(<TopBar {...props} />)
  const t = trigger('Predict')
  expect(t).toHaveAttribute('aria-expanded', 'false')
  expect(t).not.toHaveAttribute('aria-controls')
  fireEvent.click(t)
  expect(t).toHaveAttribute('aria-expanded', 'true')
  const panel = screen.getByTestId('mega-menu')
  expect(t.getAttribute('aria-controls')).toBe(panel.id)
  expect(panel.parentElement).toBe(document.body) // never clipped by the glass bar
  expect(panel).toHaveAttribute('data-group', 'Predict')
  expect(panel).toHaveTextContent(GROUP_INFO.Predict.blurb) // a group label and a one line description
  fireEvent.click(t)
  expect(t).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByTestId('mega-menu')).toBeNull()
})

test('every card has an icon, the full name, its one line question and its Alt digit; the current view is highlighted', () => {
  render(<TopBar {...props} current="backtest" />)
  fireEvent.click(trigger('Strategy'))
  const panel = screen.getByTestId('mega-menu')
  const cards = within(panel).getAllByRole('link')
  expect(cards.map((c) => c.getAttribute('href'))).toEqual(['#/backtest', '#/optimiser'])
  const bt = VIEWS.find((v) => v.id === 'backtest')!
  expect(cards[0]).toHaveTextContent(bt.label)
  expect(cards[0]).toHaveTextContent(bt.question)
  expect(cards[0]).toHaveTextContent(`Alt ${viewShortcut('backtest')}`)
  expect(cards[0].querySelector('svg')).not.toBeNull()
  expect(cards[0]).toHaveAttribute('aria-current', 'page')
  expect(cards[1]).not.toHaveAttribute('aria-current')
  expect(within(panel).getByTestId('mega-art')).toHaveAttribute('aria-hidden', 'true') // the decorative art preview
})

test('hover opens after a delay (not at once), and moving away closes it unless the pointer enters the panel', () => {
  vi.useFakeTimers()
  render(<TopBar {...props} />)
  const t = trigger('Simulate')
  fireEvent.pointerEnter(t, { pointerType: 'mouse' })
  expect(screen.queryByTestId('mega-menu')).toBeNull()
  act(() => void vi.advanceTimersByTime(HOVER_OPEN_MS - 20))
  expect(screen.queryByTestId('mega-menu')).toBeNull()
  act(() => void vi.advanceTimersByTime(40))
  expect(screen.getByTestId('mega-menu')).toBeInTheDocument()
  expect(t).toHaveAttribute('aria-expanded', 'true')
  // leave the trigger, enter the panel: it stays
  fireEvent.pointerLeave(t, { pointerType: 'mouse' })
  fireEvent.pointerEnter(screen.getByTestId('mega-menu'), { pointerType: 'mouse' })
  act(() => void vi.advanceTimersByTime(600))
  expect(screen.getByTestId('mega-menu')).toBeInTheDocument()
  // leave the panel: it closes after a delay
  fireEvent.pointerLeave(screen.getByTestId('mega-menu'), { pointerType: 'mouse' })
  act(() => void vi.advanceTimersByTime(600))
  expect(screen.queryByTestId('mega-menu')).toBeNull()
})

test('touch pointers never open a menu by hover', () => {
  vi.useFakeTimers()
  render(<TopBar {...props} />)
  fireEvent.pointerEnter(trigger('Predict'), { pointerType: 'touch' })
  act(() => void vi.advanceTimersByTime(1000))
  expect(screen.queryByTestId('mega-menu')).toBeNull()
})

test('Escape closes the menu and returns focus to its trigger', () => {
  render(<TopBar {...props} />)
  const t = trigger('Workspace')
  t.focus()
  fireEvent.click(t)
  expect(screen.getByTestId('mega-menu')).toBeInTheDocument()
  const first = within(screen.getByTestId('mega-menu')).getAllByRole('link')[0]
  first.focus()
  fireEvent.keyDown(first, { key: 'Escape' })
  expect(screen.queryByTestId('mega-menu')).toBeNull()
  expect(document.activeElement).toBe(t)
})

test('an outside click closes the menu', () => {
  render(<TopBar {...props} />)
  fireEvent.click(trigger('Simulate'))
  expect(screen.getByTestId('mega-menu')).toBeInTheDocument()
  fireEvent.pointerDown(document.body)
  expect(screen.queryByTestId('mega-menu')).toBeNull()
})

test('arrow keys: Down on a trigger enters the panel, arrows move between cards and wrap, Left and Right move between top level items', () => {
  vi.useFakeTimers()
  render(<TopBar {...props} />)
  const t = trigger('Simulate')
  t.focus()
  fireEvent.keyDown(t, { key: 'ArrowDown' })
  act(() => void vi.advanceTimersByTime(10))
  const cards = within(screen.getByTestId('mega-menu')).getAllByRole('link')
  expect(cards.map((c) => c.getAttribute('data-nav-card'))).toEqual(['simulate', 'distribution', 'compare', 'convergence', 'regime'])
  expect(document.activeElement).toBe(cards[0])
  fireEvent.keyDown(cards[0], { key: 'ArrowRight' })
  expect(document.activeElement).toBe(cards[1])
  fireEvent.keyDown(cards[1], { key: 'ArrowDown' })
  expect(document.activeElement).toBe(cards[2])
  fireEvent.keyDown(cards[2], { key: 'End' })
  expect(document.activeElement).toBe(cards[4])
  fireEvent.keyDown(cards[4], { key: 'ArrowRight' })
  expect(document.activeElement).toBe(cards[0]) // wraps
  fireEvent.keyDown(cards[0], { key: 'ArrowLeft' })
  expect(document.activeElement).toBe(cards[4])
  // Escape, then left and right between the top level items (Home, Simulate, Predict, Strategy, Workspace, Gallery)
  fireEvent.keyDown(cards[4], { key: 'Escape' })
  expect(document.activeElement).toBe(t)
  fireEvent.keyDown(t, { key: 'ArrowRight' })
  expect(document.activeElement).toBe(trigger('Predict'))
  fireEvent.keyDown(trigger('Predict'), { key: 'ArrowLeft' })
  fireEvent.keyDown(t, { key: 'ArrowLeft' })
  expect(document.activeElement).toBe(bar().getByRole('link', { name: 'Home' }))
})

test('the bar lists exactly Home, Gallery and the four menu groups, and the sliding pill follows the current view', () => {
  expect(MENU_GROUPS).toEqual(['Simulate', 'Predict', 'Strategy', 'Workspace'])
  const { rerender } = render(<TopBar {...props} current="gallery" />)
  expect(bar().getAllByRole('button').map((b) => b.textContent?.trim())).toEqual([...MENU_GROUPS])
  expect(screen.getAllByTestId('nav-pill')).toHaveLength(1)
  expect(screen.getByTestId('nav-pill').closest('a')).toHaveTextContent('Gallery')
  rerender(<TopBar {...props} current="forecast" />)
  expect(screen.getByTestId('nav-pill').closest('button')).toHaveTextContent('Predict')
})

test('the bar carries the ticker picker, the palette button, the theme switch and the help button', () => {
  render(<TopBar {...props} />)
  expect(screen.getByLabelText('Ticker')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Open command palette' }))
  expect(props.onPalette).toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Toggle theme' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }))
  expect(props.onHelp).toHaveBeenCalled()
})
