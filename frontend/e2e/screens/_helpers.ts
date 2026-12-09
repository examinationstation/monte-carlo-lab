import { expect, test as base, type Locator, type Page } from '@playwright/test'
import { engineName } from '../../src/lib/words'

export const VIEW_IDS = [
  'simulate', 'distribution', 'compare', 'forecast', 'backtest',
  'optimiser', 'regime', 'convergence', 'gallery', 'history', 'console',
] as const
export type ViewId = (typeof VIEW_IDS)[number]

/**
 * Console ALLOW LIST (Wave 13): console errors AND warnings fail every test unless they match an entry here.
 * Each entry has a reason; add nothing without one.
 */
export const CONSOLE_ALLOW: { pattern: RegExp; reason: string }[] = [
  {
    pattern: /\/api\/(engines|symbols)|502 \(Bad Gateway\)|Bad Gateway/i,
    reason: 'Startup race: the Vite proxy answers 502 before the backend has finished starting; the app retries.',
  },
]

/** True when a console line matches the allow list (specs that cannot use the shared fixture call this). */
export const allowed = (text: string, loc: string) => CONSOLE_ALLOW.some((a) => a.pattern.test(text) || a.pattern.test(loc))

/** Collects console errors and warnings and page errors in every test and asserts there are none at the end. */
export const test = base.extend<{ consoleErrors: string[]; allowConsole: RegExp[] }>({
  /** A test that provokes a browser logged failure on purpose pushes a pattern here, with the reason in a comment. */
  allowConsole: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await use([])
    },
    { auto: false },
  ],
  consoleErrors: [
    async ({ page, allowConsole }, use) => {
      const errors: string[] = []
      // Wave 12: the bare URL goes to the intro on a first visit. Specs are never a first visit (explicit hashes always pass).
      await page.addInitScript(() => {
        try {
          localStorage.setItem('omega-intro-seen', '1')
        } catch { /* ignore */ }
      })
      page.on('console', (m) => {
        const kind = m.type()
        if (kind !== 'error' && kind !== 'warning') return
        const loc = m.location()?.url ?? ''
        const text = m.text()
        if (allowed(text, loc) || allowConsole.some((p) => p.test(text) || p.test(loc))) return
        errors.push(`console ${kind}: ${text} @ ${loc}`)
      })
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
      await use(errors)
      expect(errors, 'console errors and warnings').toEqual([])
    },
    { auto: true },
  ],
})
export { expect }

/** Which top bar dropdown holds a view (Home and Gallery are direct links in the bar). */
export const NAV_GROUP: Record<ViewId | 'home', string | null> = {
  home: null, gallery: null,
  simulate: 'Simulate', distribution: 'Simulate', compare: 'Simulate', convergence: 'Simulate', regime: 'Simulate',
  forecast: 'Predict', backtest: 'Strategy', optimiser: 'Strategy', history: 'Workspace', console: 'Workspace',
}

/** Go to a view the way a person does: Home and Gallery are links in the top bar, the rest are cards in a mega menu. (Wave 10: no sidebar.) */
export async function navTo(page: Page, id: ViewId | 'home', label: string) {
  const nav = page.getByRole('navigation', { name: 'Views' })
  const group = NAV_GROUP[id]
  if (!group) {
    await nav.getByRole('link', { name: label, exact: true }).click()
  } else {
    await nav.getByRole('button', { name: group, exact: true }).click()
    await page.getByTestId('mega-menu').getByRole('link', { name: new RegExp(label) }).first().click()
    await expect(page.getByTestId('mega-menu')).toHaveCount(0)
  }
}

/** The highlighted top level item of the bar: a link (Home, Gallery) or a group button. */
export const activeNav = (page: Page): Locator => page.getByRole('navigation', { name: 'Views' }).locator('[data-active="true"]')

/** Wait until the backend answers through the Vite proxy. */
export async function backendReady(page: Page) {
  await expect
    .poll(async () => (await page.request.get('/api/health').catch(() => null))?.status() ?? 0, { timeout: 60_000 })
    .toBe(200)
}

/** Open the app at a view by hash (full page load). */
export async function openView(page: Page, id: ViewId) {
  await backendReady(page)
  // Wave 9 adds scroll reveals, tilt and an animated backdrop: specs run with reduced motion so content is static.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`/#/${id}`)
  await expect(page.locator(`[data-view="${id}"]`)).toBeVisible()
}

/** Open every collapsed "Advanced" disclosure inside `scope` (secondary fields live there since Wave 9). Idempotent. */
export async function openAdvanced(scope: Locator) {
  const toggles = scope.getByRole('button', { name: /Advanced/ })
  await toggles.first().waitFor({ state: 'visible', timeout: 30_000 }) // lazy views mount after the hash change
  const n = await toggles.count()
  for (let i = 0; i < n; i++) {
    const t = toggles.nth(i)
    if ((await t.getAttribute('aria-expanded')) === 'false') await t.click()
  }
}

/** The active view's container. */
export const view = (page: Page, id: ViewId): Locator => page.locator(`[data-view="${id}"]`)

/** Switch view through the hash (keeps SPA state, like a nav click). */
export async function goHash(page: Page, id: ViewId) {
  await page.evaluate((v) => { location.hash = `/${v}` }, id)
  await expect(view(page, id)).toBeVisible()
}

export const runBtn = (page: Page) => page.getByRole('button', { name: 'Run', exact: true })

/**
 * Start a run by clicking the Run button (Wave 14c). The old workaround (Ctrl+Enter) no longer works after a field edit:
 * Slider.tsx and SymbolPicker.tsx call preventDefault on every Enter keydown, Ctrl+Enter included, and the shortcut
 * handler (state/shortcuts.ts) skips defaultPrevented events, so the documented "run from anywhere" shortcut does nothing
 * while a number field or the symbol box has focus. simulate.spec.ts pins that with a test.fail test. The old Run button
 * bug (fitted values failing native step validation) is fixed (step="any").
 */
export async function clickRun(page: Page) {
  await runBtn(page).click()
}

/** Plotly charts in `scope` that have drawn traces and have a real size. */
export async function expectPlots(scope: Locator, min = 1) {
  const plots = scope.locator('.js-plotly-plot')
  await expect.poll(() => plots.count(), { timeout: 20_000 }).toBeGreaterThanOrEqual(min)
  await expect
    .poll(
      () =>
        plots.evaluateAll((els) =>
          els.every((e: any) => {
            const r = (e as HTMLElement).getBoundingClientRect()
            return Array.isArray(e.data) && e.data.length > 0 && r.width > 50 && r.height > 50
          }),
        ),
      { timeout: 20_000 },
    )
    .toBe(true)
}

/** Type a value into a SliderField number box and commit it (Enter). */
export async function setField(scope: Locator, name: string, value: number | string) {
  const f = scope.getByRole('spinbutton', { name, exact: true })
  await f.fill(String(value))
  await f.press('Enter')
}
export const setPaths = (scope: Locator, n: number) => setField(scope, 'Number of paths', n)

/** Simulate view: SPY, 2016 onward, 1000 paths (slider minimum), run and wait for the result. */
export async function runSimulate(page: Page, opts: { engine?: string; seed?: number } = {}) {
  const sim = view(page, 'simulate')
  await openAdvanced(sim)
  await sim.locator('#cb-start').fill('2016-01-01')
  await sim.locator('#cb-end').fill('2026-01-01')
  await setPaths(sim, 1000)
  if (opts.engine) {
    await expect(sim.locator(`#cb-engine option[value="${opts.engine}"]`)).toBeEnabled()
    await sim.locator('#cb-engine').selectOption(opts.engine)
  }
  if (opts.seed != null) await sim.locator('#cb-seed').fill(String(opts.seed))
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/simulate') && r.request().method() === 'POST', { timeout: 60_000 }),
    clickRun(page),
  ])
  expect(resp.status()).toBe(200)
  await expect(sim.getByTestId('meta-line')).toContainText(engineName(opts.engine ?? 'gbm'), { timeout: 30_000 })
  await expect(sim.getByTestId('stat-card')).toHaveCount(4)
}

/** Forecast Lab: random_walk + drift, horizon 5, holdout 60, step 5, 200 samples. */
export async function runForecast(page: Page) {
  const f = view(page, 'forecast')
  await openAdvanced(f)
  await f.getByLabel('Start date (optional)', { exact: true }).fill('2016-01-01')
  await f.getByLabel('End date (optional)', { exact: true }).fill('2026-01-01')
  for (const m of ['ARIMA', 'Gradient Boosted Trees']) {
    const cb = f.getByRole('checkbox', { name: m, exact: true })
    if (await cb.count()) await cb.setChecked(false, { force: true })
  }
  await f.getByLabel('Horizon (days)', { exact: true }).fill('5')
  await f.getByLabel('Holdout (days)', { exact: true }).fill('60')
  await f.getByLabel('Step (days)', { exact: true }).fill('5')
  await f.getByLabel('Samples', { exact: true }).fill('200')
  await expect(f.getByTestId('estimate-text')).toBeVisible({ timeout: 20_000 })
  await f.getByRole('button', { name: 'Run forecast' }).click()
  await expect(f.getByTestId('forecast-results')).toBeVisible({ timeout: 60_000 })
}

/** Optimiser: sma_cross on a 2x2 grid. */
export async function runOptimiser(page: Page) {
  const o = view(page, 'optimiser')
  await openAdvanced(o)
  await o.getByLabel('Start date (optional)', { exact: true }).fill('2016-01-01')
  await o.getByLabel('End date (optional)', { exact: true }).fill('2026-01-01')
  await expect(o.getByLabel('Fast Window values', { exact: true })).toBeVisible()
  await o.getByLabel('Fast Window values', { exact: true }).fill('10, 20')
  await o.getByLabel('Slow Window values', { exact: true }).fill('100, 200')
  await expect(o.getByTestId('cell-count')).toContainText('4 grid cells')
  await o.getByRole('button', { name: 'Run optimiser' }).click()
  await expect(o.getByTestId('optimise-results')).toBeVisible({ timeout: 90_000 })
}

/** Engine compare: gbm + merton at 1000 paths. */
export async function runCompare(page: Page) {
  const c = view(page, 'compare')
  await c.getByLabel('Paths per engine', { exact: true }).fill('1000')
  await expect(c.getByRole('checkbox', { name: engineName('gbm'), exact: true })).toBeChecked()
  await expect(c.getByRole('checkbox', { name: engineName('merton'), exact: true })).toBeChecked()
  await c.getByRole('button', { name: 'Run comparison' }).click()
  await expect(c.getByTestId('tail-row')).toHaveCount(2, { timeout: 60_000 })
}

/** Backtest Studio: choose strategy/mode and fill mode params (labels are the raw param names). */
export async function backtestSetup(
  page: Page,
  o: { strategy?: string; mode: string; start?: string; modeParams?: Record<string, string> },
) {
  const b = view(page, 'backtest')
  await expect(b.getByRole('button', { name: 'Run backtest' })).toBeVisible()
  await openAdvanced(b)
  await b.getByLabel('Start', { exact: true }).fill(o.start ?? '2016-01-01')
  await b.getByLabel('End', { exact: true }).fill('2026-01-01')
  if (o.strategy) await b.getByLabel('Strategy', { exact: true }).selectOption(o.strategy)
  await b.getByLabel('Mode', { exact: true }).selectOption(o.mode)
  for (const [k, v] of Object.entries(o.modeParams ?? {})) {
    const jsonField = b.getByLabel(`${k} as JSON text`)
    if (await jsonField.count()) await jsonField.fill(v)
    else await b.getByTestId('mode-params').getByLabel(k, { exact: true }).fill(v)
  }
  return b
}

/** Backtest Studio: fill the structured parameter grid (add each value with the box and Enter). */
export async function fillGrid(b: Locator, grid: Record<string, number[]>) {
  for (const [param, label] of [['fast', 'Fast Window'], ['slow', 'Slow Window']] as const) {
    const box = b.getByTestId(`grid-row-${param}`).getByLabel(`Add a value for ${label}`)
    for (const v of grid[param] ?? []) {
      await box.fill(String(v))
      await box.press('Enter')
    }
  }
}
