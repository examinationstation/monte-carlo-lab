import type { Locator, Page } from '@playwright/test'
import { clickRun, expect, test } from './screens/_helpers' // shared fixture: console errors and warnings fail the test

/** Opens the form's Advanced disclosure (dates, source, seed, quasi Monte Carlo, price levels) when it is closed. */
async function openAdvanced(page: Page) {
  const b = page.getByRole('button', { name: /Advanced/ })
  if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click()
}

/** Full word engine names, as the page shows them (a copy of the words dictionary; e2e cannot import from src). */
const ENGINE_WORDS: Record<string, string> = {
  gbm: 'Geometric Brownian Motion', heston: 'Heston Stochastic Volatility', hmm: 'Hidden Markov Regimes', copula: 'Copula for Several Assets', garch: 'GARCH',
}

const runBtn = (page: Page) => page.getByRole('button', { name: 'Run', exact: true })

/** Click Run, wait for the /simulate response and for the result of `engine` to be on screen. */
async function run(page: Page, engine: string) {
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/simulate') && r.request().method() === 'POST', { timeout: 60_000 }),
    clickRun(page),
  ])
  expect(resp.status()).toBe(200)
  await expect(page.getByTestId('meta-line')).toContainText(`engine ${ENGINE_WORDS[engine] ?? engine}`, { timeout: 30_000 })
  await expect(page.getByTestId('stat-card')).toHaveCount(4)
}

/** The model panels (volatility fan, regimes, asset fans, correlation, diagnostics) live in the Details disclosure. */
async function openDetails(page: Page) {
  const b = page.getByTestId('sim-details').getByRole('button', { name: 'Details', exact: true })
  if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click()
}

async function setup(page: Page, engine: string, source = 'sample') {
  await page.goto('/#/simulate')
  await openAdvanced(page)
  await page.getByLabel('Source', { exact: true }).selectOption(source)
  // engine options come from /engines; wait until the target one is enabled
  await expect(page.locator(`#cb-engine option[value="${engine}"]`)).toBeEnabled()
  await page.getByLabel('Engine', { exact: true }).selectOption(engine)
}

const plot = (page: Page, panel?: string): Locator =>
  page.locator(`${panel ? `[data-testid="${panel}"] ` : ''}.js-plotly-plot`)

/** Wait for Plotly to have drawn into the element, then return a summary of its traces. */
async function traces(el: Locator) {
  await expect.poll(() => el.first().evaluate((e: any) => (e.data ? e.data.length : 0)), { timeout: 15_000 }).toBeGreaterThan(0)
  return el.first().evaluate((e: any) => ({
    data: (e.data as any[]).map((t) => ({
      type: t.type as string,
      name: t.name as string | undefined,
      stackgroup: t.stackgroup as string | undefined,
      x: t.type === 'heatmap' ? (t.x as string[]) : undefined,
    })),
    canvases: e.querySelectorAll('canvas').length,
  }))
}

const xRange = (el: Locator) => el.first().evaluate((e: any) => JSON.stringify(e._fullLayout.xaxis.range))

test('engine picker lists 13 engines; heston disables QMC with a tooltip', async ({ page }) => {
  const enginesResp = page.waitForResponse((r) => r.url().endsWith('/engines') && r.status() === 200)
  await page.goto('/#/simulate')
  const body = await (await enginesResp).json()
  expect(Array.isArray(body) ? body.length : -1).toBe(13)

  const options = page.locator('#cb-engine option')
  await expect(options).toHaveCount(13)
  await expect(page.locator('#cb-engine option[value="heston"]')).toBeEnabled()

  await openAdvanced(page)
  const qmc = page.getByLabel('Quasi Monte Carlo', { exact: true })
  await expect(qmc).toBeEnabled() // gbm supports QMC
  await page.getByLabel('Engine', { exact: true }).selectOption('heston')
  await expect(qmc).toBeDisabled()
  await expect(page.locator('label[title*="quasi Monte Carlo"]')).toHaveCount(1)
})

test('heston (sample): Path fan and Volatility fan render and end at the same horizon date', async ({ page }) => {
  await setup(page, 'heston')
  await run(page, 'heston')

  await openDetails(page)
  const fan = plot(page, 'sim-chart').first()
  const vol = plot(page, 'panel-volfan')
  await expect(vol).toHaveCount(1)
  const f = await traces(fan)
  const v = await traces(vol)
  expect(f.data.length).toBeGreaterThan(0) // Fan view is plain scatter; the Paths view is checked below
  expect(v.data.length).toBeGreaterThan(0)

  // Wave 13: the main chart frames the last half year of history and the volatility fan the last two years, so only the
  // right edge (the end of the forecast horizon) is shared.
  const a = JSON.parse(await xRange(fan)) as string[]
  const b = JSON.parse(await xRange(vol)) as string[]
  expect(a.length).toBe(2)
  const dayMs = 86_400_000
  expect(Math.abs(Date.parse(a[1].replace(' ', 'T')) - Date.parse(b[1].replace(' ', 'T')))).toBeLessThan(2 * dayMs)

  await page.getByRole('radio', { name: 'Paths', exact: true }).click()
  await expect.poll(async () => (await traces(fan)).data.some((d) => d.type === 'scattergl'), { timeout: 20_000 }).toBe(true)
})

test('hmm (sample): RegimeChart has a heatmap and one price trace per label', async ({ page }) => {
  await setup(page, 'hmm')
  await run(page, 'hmm')
  await openDetails(page)

  const regime = plot(page, 'regime-chart')
  await expect(regime).toHaveCount(1)
  const r = await traces(regime)
  const heat = r.data.filter((t) => t.type === 'heatmap')
  expect(heat).toHaveLength(1)
  const labels = heat[0].x ?? []
  expect(labels.length).toBeGreaterThanOrEqual(2)
  const price = r.data.filter((t) => t.type === 'scatter' && !t.stackgroup)
  expect(price.map((t) => t.name)).toEqual(labels)
})

test('copula (sample): 3 assets + portfolio, 2 heatmaps, student t in Model details', async ({ page }) => {
  await setup(page, 'copula')
  const sym = page.locator('#cb-copula')
  await expect(sym).toBeVisible()
  await expect(runBtn(page)).toBeDisabled() // needs at least one extra symbol
  for (const s of ['QQQ', 'BTC/USD']) {
    await sym.fill(s)
    await sym.press('Enter')
    await expect(page.getByRole('button', { name: `Remove ${s}` })).toBeVisible()
  }
  await run(page, 'copula')
  await openDetails(page)

  await expect(page.getByTestId('asset-fans')).toBeVisible()
  await expect(page.getByTestId('asset-mini')).toHaveCount(4) // SPY, QQQ, BTC/USD + portfolio
  const corr = plot(page, 'correlation-heatmap')
  const c = await traces(corr)
  expect(c.data.filter((t) => t.type === 'heatmap')).toHaveLength(2)

  await page.getByLabel('Family', { exact: true }).selectOption('student_t')
  await run(page, 'copula')
  await openDetails(page)
  const row = page
    .getByTestId('diagnostics-table')
    .getByRole('row')
    .filter({ hasText: 'Copula Family' })
    .filter({ hasText: 'student t' })
  await expect(row.first()).toBeVisible()
})

test('privacy: every Plotly element has no cloud/Chart Studio/logo', async ({ page }) => {
  await setup(page, 'heston')
  await run(page, 'heston')
  await openDetails(page)
  await traces(plot(page, 'panel-volfan'))

  const audit = async () => {
    // Wait until the number of plots is stable (a new result mounts and unmounts panels).
    let prev = -1
    await expect.poll(async () => { const c = await plot(page).count(); const same = c === prev; prev = c; return same }, { timeout: 15_000, intervals: [700] }).toBe(true)
    const n = await plot(page).count()
    expect(n).toBeGreaterThan(0)
    for (let i = 0; i < n; i++) {
      const el = plot(page).nth(i)
      await traces(el)
      const ctx = await el.evaluate((e: any) => ({
        displaylogo: e._context.displaylogo,
        showSendToCloud: e._context.showSendToCloud,
        showEditInChartStudio: e._context.showEditInChartStudio,
        titles: Array.from(e.querySelectorAll('.modebar-btn')).map((b: any) => b.getAttribute('data-title') ?? ''),
      }))
      expect(ctx.displaylogo).toBe(false)
      expect(ctx.showSendToCloud).toBe(false)
      expect(ctx.showEditInChartStudio ?? false).toBe(false) // key may be absent from _context in this Plotly build
      for (const t of ctx.titles) expect(t).not.toMatch(/share|chart studio|cloud/i)
    }
    return n
  }
  expect(await audit()).toBeGreaterThanOrEqual(2)

  await page.getByLabel('Engine', { exact: true }).selectOption('hmm')
  await run(page, 'hmm')
  await openDetails(page)
  await traces(plot(page, 'regime-chart'))
  expect(await audit()).toBeGreaterThanOrEqual(2)
})

test('volatility override: the Volatility slider field goes into the request body as a daily sigma', async ({ page }) => {
  await setup(page, 'gbm')
  await run(page, 'gbm')

  const vol = page.getByRole('spinbutton', { name: 'Volatility', exact: true })
  await expect(vol).toBeEnabled()
  const fitted = Number(await vol.inputValue()) // annual percent
  expect(fitted).toBeGreaterThan(0)
  const target = Number((fitted * 1.5).toFixed(1))
  // Auto update re-runs 400 ms after the committed change; that run carries the override.
  const [req] = await Promise.all([
    page.waitForRequest((r) => r.url().includes('/api/simulate') && r.method() === 'POST'),
    vol.fill(String(target)).then(() => vol.press('Enter')),
  ])
  const sent = req.postDataJSON()
  expect(sent.engine_params).toBeTruthy()
  // annual percent to daily: divide by 100 and by the square root of 252 (equities)
  expect(sent.engine_params.sigma).toBeCloseTo(target / 100 / Math.sqrt(252), 4)
  await expect(page.getByTestId('meta-line')).toContainText('engine Geometric Brownian Motion', { timeout: 30_000 })
  await expect(page.getByRole('button', { name: 'Reset to fitted' })).toBeVisible()
})

test('real-data smoke: garch on SPY via yfinance', async ({ page }) => {
  test.setTimeout(90_000)
  await setup(page, 'garch', 'yfinance')
  await run(page, 'garch')
  await expect(page.getByTestId('sample-banner')).toHaveCount(0)
  await expect(page.getByTestId('stat-card').filter({ hasText: /^Value at risk \(95%\)/ })).toContainText(/-?\d+(\.\d+)?%/)
  await traces(plot(page, 'sim-chart').first())
})
