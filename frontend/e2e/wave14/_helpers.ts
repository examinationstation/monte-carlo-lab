import { expect, type Locator, type Page } from '@playwright/test'
import { test as base, allowed } from '../screens/_helpers'

export { expect }
export { openAdvanced, setField, backendReady } from '../screens/_helpers'

/**
 * Wave 14 test fixture: the shared console guard (console error, console warning and pageerror fail the test; allow list lives in
 * screens/_helpers.ts with reasons) plus a POST log of /api/simulate request bodies.
 */
export const test = base.extend<{ posts: Record<string, any>[] }>({
  posts: async ({ page }, provide) => {
    const bodies: Record<string, any>[] = []
    page.on('request', (r) => {
      if (r.method() === 'POST' && /\/api\/simulate(\?|$)/.test(r.url())) {
        try { bodies.push(r.postDataJSON()) } catch { bodies.push({}) }
      }
    })
    await provide(bodies)
  },
})
export { allowed }

export const SIM = '[data-view="simulate"]'
export const sim = (page: Page): Locator => page.locator(SIM)

/** A fast deterministic URL: sample source, small run. */
export const FAST = 's=SPY&src=sample&n=2000&h=126&seed=7'

/** Open the simulator by hash. `reduced` emulates prefers-reduced-motion before load. */
export async function openSim(page: Page, query = '', opts: { reduced?: boolean } = {}) {
  await expect.poll(async () => (await page.request.get('/api/health').catch(() => null))?.status() ?? 0, { timeout: 60_000 }).toBe(200)
  await page.emulateMedia({ reducedMotion: opts.reduced ? 'reduce' : 'no-preference' })
  await page.goto(`/#/simulate${query ? `?${query}` : ''}`)
  await expect(sim(page)).toBeVisible()
}

/** Open with run=1 and wait for the first result. */
export async function openAndRun(page: Page, query = FAST, opts: { reduced?: boolean } = {}) {
  // Not run=1: see url.spec.ts (run=1 is lost under React StrictMode in dev, pinned there by a test.fail).
  await openSim(page, query, opts)
  await expect(sim(page).getByRole('button', { name: 'Run', exact: true })).toBeEnabled()
  await runKeys(page)
  await expectResult(page)
}

export async function expectResult(page: Page, timeout = 60_000) {
  await expect(sim(page).getByTestId('verdict')).toBeVisible({ timeout })
  await expect(sim(page).getByTestId('stat-card')).toHaveCount(4, { timeout })
}

/** Run with Ctrl+Enter and wait for the POST to answer. */
export async function runKeys(page: Page) {
  const isSim = (u: string, m: string) => /\/api\/simulate(\?|$)/.test(u) && m === 'POST'
  const resp = page.waitForResponse((r) => isSim(r.url(), r.request().method()), { timeout: 120_000 })
  resp.catch(() => undefined)
  // The shortcut registers a moment after the view mounts: press again if no request starts.
  for (let attempt = 0; attempt < 4; attempt++) {
    const started = page.waitForRequest((r) => isSim(r.url(), r.method()), { timeout: 4000 }).catch(() => null)
    await page.keyboard.press('Control+Enter')
    if (await started) break
    if (attempt === 3) throw new Error('Ctrl+Enter never started a run')
  }
  return resp
}

export const viewToggle = (page: Page) => sim(page).getByRole('radiogroup', { name: 'Chart view' })
export const chartBox = (page: Page) => sim(page).getByTestId('sim-chart').getByRole('group', { name: /Simulation chart/ })

/** Trace types of the first plotly chart in the simulator chart card. */
export const traceTypes = (page: Page) =>
  page.evaluate(() => {
    const el = document.querySelector('[data-testid="sim-chart"] .js-plotly-plot') as (HTMLElement & { data?: { type?: string }[] }) | null
    return (el?.data ?? []).map((t) => t.type ?? 'scatter')
  })

/** Text of the whole body must never show NaN, Infinity or "undefined". */
export async function expectNoBadNumbers(page: Page) {
  const text = await page.locator('body').innerText()
  expect(text).not.toMatch(/\bNaN\b|\bInfinity\b|-Infinity|\bundefined\b|\[object Object\]/)
}

/** Percentile of a sorted copy. */
export function pct(a: number[], p: number): number {
  if (a.length === 0) return NaN
  const s = [...a].sort((x, y) => x - y)
  const i = (s.length - 1) * p
  const lo = Math.floor(i)
  const hi = Math.ceil(i)
  return s[lo] + (s[hi] - s[lo]) * (i - lo)
}

/** Scroll a locator fully into the viewport and return its box (mouse coordinates must be inside the viewport). */
export async function rectOf(loc: Locator) {
  await loc.scrollIntoViewIfNeeded()
  await loc.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' })) // instant: the app scrolls smoothly, and a box read mid-scroll misses the target
  const b = await loc.boundingBox()
  if (!b) throw new Error('no box')
  return b
}
