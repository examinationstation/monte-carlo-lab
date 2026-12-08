import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('plotly.js-dist-min', () => {
  const api = { react: vi.fn(() => Promise.resolve()), purge: vi.fn(), relayout: vi.fn(() => Promise.resolve()), downloadImage: vi.fn(), Plots: { resize: vi.fn() } }
  return { default: api, ...api }
})

import HomeView from '../../src/views/home'
import { resetHeroCache } from '../../src/views/home/useTerrain'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const HOME_OWN_WORDS = 57 // was 43 before Wave 12: plus a short line, a tour link, three card lines and the two word Research only pill, minus the greeting

/** Words in text nodes that are not CSS, tooltip bodies or hidden. */
function visibleWords(root: HTMLElement): number {
  let n = 0
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let t = walk.nextNode(); t; t = walk.nextNode()) {
    const el = t.parentElement
    if (!el || el.closest('style,script,[role="tooltip"],[hidden],[aria-hidden="true"]')) continue
    n += (t.textContent ?? '').split(/\s+/).filter(Boolean).length
  }
  return n
}

/** Words of Home's own text in its empty, offline state (no gallery items, no runs, no simulation). Excludes the shared chrome. */
describe('Home word count', () => {
  it('stays within the Home budget share', async () => {
    resetHeroCache()
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)))
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <HomeView />
      </QueryClientProvider>,
    )
    await screen.findByTestId('home-root')
    const words = visibleWords(document.body)
    expect(words).toBeLessThanOrEqual(HOME_OWN_WORDS)
  })
})
