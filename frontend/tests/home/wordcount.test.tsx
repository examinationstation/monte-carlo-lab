import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import HomeView from '../../src/views/home'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const HOME_OWN_WORDS = 190 // the dashboard is denser than the old Home: headline, hero, metrics, watchlist, featured study, explore, distribution, telemetry (loading state)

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

/** Words of Home's own text in its offline, still loading state. Excludes the shared chrome. */
describe('Home word count', () => {
  it('stays within the Home budget share', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)))
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <HomeView />
      </QueryClientProvider>,
    )
    await screen.findByTestId('home-root')
    expect(visibleWords(document.body)).toBeLessThanOrEqual(HOME_OWN_WORDS)
  })
})
