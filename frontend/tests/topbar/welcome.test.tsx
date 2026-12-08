import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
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
  it('has no icon-only Welcome link in the bar (it read as an unlabelled glyph); activeNavItem still knows the intro view', () => {
    render(<TopBar {...props} />)
    expect(screen.queryByTestId('welcome-link')).toBeNull()
    expect(activeNavItem('intro' as ViewId)).toBe('intro')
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
