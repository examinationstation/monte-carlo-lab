import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { activeNavItem, ShortcutHelp, TopBar } from '../../src/components'
import type { ViewId } from '../../src/views/meta'

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const props = { current: 'home' as ViewId, onHelp: vi.fn(), onPalette: vi.fn(), symbol: 'SPY', onSymbol: vi.fn() }

describe('Welcome entry in the top bar', () => {
  it('links the bar to #/intro with an accessible name, outside the view menus', () => {
    render(<TopBar {...props} />)
    const link = screen.getByTestId('welcome-link')
    expect(link).toHaveAttribute('href', '#/intro')
    expect(link).toHaveAccessibleName('Welcome')
    expect(within(screen.getByRole('navigation', { name: 'Views' })).queryByTestId('welcome-link')).toBeNull()
    expect(link).not.toHaveAttribute('aria-current')
  })

  it('marks the link as the current page on the intro view, and activeNavItem says so', () => {
    render(<TopBar {...props} current={'intro' as ViewId} />)
    expect(screen.getByTestId('welcome-link')).toHaveAttribute('aria-current', 'page')
    expect(activeNavItem('intro' as ViewId)).toBe('intro')
  })

  it('hides the icon link below 1280 px so the bar does not widen (the class gate is the contract)', () => {
    render(<TopBar {...props} />)
    const gate = screen.getByTestId('welcome-link').closest('span.hidden')!
    expect(gate.className).toContain('min-[1280px]:inline-flex')
  })

  it('adds Welcome to the mobile sheet', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width: 899px'), media: q, addEventListener() {}, removeEventListener() {} }))
    render(<TopBar {...props} />)
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    const item = await screen.findByTestId('sheet-welcome')
    expect(item).toHaveAttribute('href', '#/intro')
    expect(item).toHaveTextContent('Welcome')
    fireEvent.click(item)
    await waitFor(() => expect(screen.queryByTestId('mobile-sheet')).toBeNull())
  })

  it('offers What is this lab in the shortcut help and closes it on click', () => {
    const onClose = vi.fn()
    render(<ShortcutHelp onClose={onClose} />)
    const a = screen.getByTestId('help-welcome')
    expect(a).toHaveAttribute('href', '#/intro')
    fireEvent.click(a)
    expect(onClose).toHaveBeenCalled()
  })
})
