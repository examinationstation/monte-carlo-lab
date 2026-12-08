import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { INTRO_SEEN_KEY, parseHash, transitionView } from '../../src/views/Nav'

beforeEach(() => {
  document.documentElement.removeAttribute('data-vt')
})
afterEach(() => {
  vi.unstubAllGlobals()
  delete (document as unknown as { startViewTransition?: unknown }).startViewTransition
  window.localStorage.setItem(INTRO_SEEN_KEY, '1')
})

// ---------- first visit gate ----------

test('empty hash with no intro flag opens the dashboard (home); `#/` too', () => {
  window.localStorage.removeItem(INTRO_SEEN_KEY)
  expect(parseHash('')).toBe('home')
  expect(parseHash('#')).toBe('home')
  expect(parseHash('#/')).toBe('home')
})

test('empty hash with the flag goes to Home', () => {
  window.localStorage.setItem(INTRO_SEEN_KEY, '1')
  expect(parseHash('')).toBe('home')
  expect(parseHash('#/')).toBe('home')
})

test('an explicit hash is never redirected, flag or not', () => {
  for (const flag of [true, false]) {
    if (flag) window.localStorage.setItem(INTRO_SEEN_KEY, '1')
    else window.localStorage.removeItem(INTRO_SEEN_KEY)
    expect(parseHash('#/simulate')).toBe('simulate')
    expect(parseHash('#/home')).toBe('home')
    expect(parseHash('#/intro')).toBe('intro')
    expect(parseHash('#/backtest?x=1')).toBe('backtest')
  }
})

test('an unknown hash falls back to Home even on a first visit (it is not empty)', () => {
  window.localStorage.removeItem(INTRO_SEEN_KEY)
  expect(parseHash('#/nowhere')).toBe('home')
})

test('blocked storage never traps anyone on the intro', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  expect(parseHash('')).toBe('home')
  vi.restoreAllMocks()
})

// ---------- transition fallback ----------

test('without the View Transitions API the update runs plainly and no transition marker is left', () => {
  const update = vi.fn()
  transitionView(update)
  expect(update).toHaveBeenCalledTimes(1)
  expect(document.documentElement.hasAttribute('data-vt')).toBe(false)
})

test('with the API the update runs inside startViewTransition and the marker clears when it finishes', async () => {
  let done!: () => void
  const finished = new Promise<void>((r) => (done = r))
  const start = vi.fn((cb: () => void) => {
    cb()
    return { finished }
  })
  ;(document as unknown as { startViewTransition: unknown }).startViewTransition = start
  const update = vi.fn()
  transitionView(update)
  expect(start).toHaveBeenCalledTimes(1)
  expect(update).toHaveBeenCalledTimes(1)
  expect(document.documentElement.hasAttribute('data-vt')).toBe(true)
  done()
  await finished
  await Promise.resolve()
  expect(document.documentElement.hasAttribute('data-vt')).toBe(false)
})

test('under reduced motion the API is not used and the update still runs once', () => {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('prefers-reduced-motion'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }))
  const start = vi.fn()
  ;(document as unknown as { startViewTransition: unknown }).startViewTransition = start
  const update = vi.fn()
  transitionView(update)
  expect(start).not.toHaveBeenCalled()
  expect(update).toHaveBeenCalledTimes(1)
})

test('if startViewTransition throws, the update still runs once and the marker is cleared', () => {
  ;(document as unknown as { startViewTransition: unknown }).startViewTransition = () => {
    throw new Error('nope')
  }
  const update = vi.fn()
  transitionView(update)
  expect(update).toHaveBeenCalledTimes(1)
  expect(document.documentElement.hasAttribute('data-vt')).toBe(false)
})

test('with html data-motion off the API is not used and the update still runs once', () => {
  document.documentElement.setAttribute('data-motion', 'off')
  try {
    const start = vi.fn()
    ;(document as unknown as { startViewTransition: unknown }).startViewTransition = start
    const update = vi.fn()
    transitionView(update)
    expect(start).not.toHaveBeenCalled()
    expect(update).toHaveBeenCalledTimes(1)
  } finally {
    document.documentElement.removeAttribute('data-motion')
  }
})
