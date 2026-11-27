import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { GROUP_INFO, VIEWS } from '../../src/views/meta'
import { SHORTCUTS, TopBar, ShortcutHelp } from '../../src/components'
import { hasForbiddenDash } from '../../src/lib/words'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('every view label, title, blurb and question, and every group blurb, is free of underscores and dashes', () => {
  for (const v of VIEWS) {
    for (const t of [v.label, v.title, v.blurb, v.question]) expect(hasForbiddenDash(t), `${v.id}: ${t}`).toBe(false)
  }
  for (const g of Object.values(GROUP_INFO)) {
    expect(hasForbiddenDash(g.label)).toBe(false)
    expect(hasForbiddenDash(g.blurb), g.blurb).toBe(false)
  }
  for (const [k, d] of SHORTCUTS) {
    expect(hasForbiddenDash(k.replace(/Alt\+|Ctrl\+/g, '')), k).toBe(false)
    expect(hasForbiddenDash(d), d).toBe(false)
  }
})

test('the top bar, a mega menu and the shortcut help carry no underscore, dash or ISO date in their text, labels or titles', () => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))))
  const { container } = render(<TopBar current="forecast" onHelp={() => {}} onPalette={() => {}} symbol="BRK-B" onSymbol={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'Simulate' }))
  const all = [container, document.body]
  const strings: string[] = []
  for (const root of all) {
    strings.push(root.textContent ?? '')
    root.querySelectorAll('[aria-label],[title],[placeholder]').forEach((el) => {
      for (const a of ['aria-label', 'title', 'placeholder']) {
        const v = el.getAttribute(a)
        if (v) strings.push(v)
      }
    })
  }
  for (const s of strings) expect(hasForbiddenDash(s), s.slice(0, 120)).toBe(false) // the ticker BRK-B is allowed
  cleanup()
  render(<ShortcutHelp onClose={() => {}} />)
  expect(hasForbiddenDash(document.body.textContent ?? '')).toBe(false)
})
