import { expect, test as base, type Locator, type Page } from '@playwright/test'

// Collects console errors / page errors in every test and asserts there are none at the end.
const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = []
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(`console: ${m.text()}`)
      })
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
      await use(errors)
      expect(errors, 'console errors').toEqual([])
    },
    { auto: true },
  ],
})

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
    runBtn(page).click(),
  ])
  expect(resp.status()).toBe(200)
  await expect(page.getByTestId('meta-line')).toContainText(`engine ${ENGINE_WORDS[engine] ?? engine}`, { timeout: 30_000 })
  await expect(page.getByTestId('stat-card')).toHaveCount(8)
}

async function setup(page: Page, engine: string, source = 'sample') {
  await page.goto('/#/simulate')
  await openAdvanced(page)
  await page.getByLabel('Source').selectOption(source)
  // engine options come from /engines; wait until the target one is enabled
  await expect(page.locator(`#cb-engine option[value="${engine}"]`)).toBeEnabled()
  await page.getByLabel('Engine').selectOption(engine)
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
  const qmc = page.getByLabel('Quasi Monte Carlo')
  await expect(qmc).toBeEnabled() // gbm supports QMC
  await page.getByLabel('Engine').selectOption('heston')
  await expect(qmc).toBeDisabled()
  await expect(page.locator('label[title*="quasi Monte Carlo"]')).toHaveCount(1)
})

test('heston (sample): PathFan and VolFan render with the same x range', async ({ page }) => {
  await setup(page, 'heston')
  await run(page, 'heston')

  const fan = plot(page).first()
  const vol = plot(page, 'panel-volfan')
  await expect(vol).toHaveCount(1)
  const f = await traces(fan)
  const v = await traces(vol)
  expect(f.data[0].type).toBe('scattergl')
  expect(v.data.length).toBeGreaterThan(0)

  const a = await xRange(fan)
  const b = await xRange(vol)
  expect(a).not.toBe('undefined')
  expect(a).toBe(b)
})

test('hmm (sample): RegimeChart has a heatmap and one price trace per label', async ({ page }) => {
  await setup(page, 'hmm')
  await run(page, 'hmm')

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

  await expect(page.getByTestId('asset-fans')).toBeVisible()
  await expect(page.getByTestId('asset-mini')).toHaveCount(4) // SPY, QQQ, BTC/USD + portfolio
  const corr = plot(page, 'correlation-heatmap')
  const c = await traces(corr)
  expect(c.data.filter((t) => t.type === 'heatmap')).toHaveLength(2)

  await page.getByLabel('Family').selectOption('student_t')
  await run(page, 'copula')
  await page.getByRole('button', { name: /Model details/ }).click()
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
  await traces(plot(page, 'panel-volfan'))

  const audit = async () => {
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

  await page.getByLabel('Engine').selectOption('hmm')
  await run(page, 'hmm')
  await traces(plot(page, 'regime-chart'))
  expect(await audit()).toBeGreaterThanOrEqual(2)
})

test('engine-params override: sigma goes into the request body', async ({ page }) => {
  await setup(page, 'gbm')
  await run(page, 'gbm')

  await openAdvanced(page) // the fitted parameters live inside the Advanced drawer and have no toggle of their own
  await expect(page.getByTestId('engine-params')).toBeVisible()
  const sigma = page.locator('#param-sigma')
  await expect(sigma).toBeVisible()
  const fitted = Number(await sigma.inputValue())
  expect(fitted).toBeGreaterThan(0)
  const target = Number((fitted * 1.5).toPrecision(4))
  await sigma.fill(String(target))
  await expect(page.getByTestId('engine-params')).toContainText('Engine parameters (1 override)')

  const [req] = await Promise.all([
    page.waitForRequest((r) => r.url().includes('/api/simulate') && r.method() === 'POST'),
    runBtn(page).click(),
  ])
  const sent = req.postDataJSON()
  expect(sent.engine_params).toBeTruthy()
  expect(sent.engine_params.sigma).toBeCloseTo(target, 8)
  await expect(page.getByTestId('meta-line')).toContainText('engine Geometric Brownian Motion', { timeout: 30_000 })
})

test('real-data smoke: garch on SPY via yfinance', async ({ page }) => {
  test.setTimeout(90_000)
  await setup(page, 'garch', 'yfinance')
  await run(page, 'garch')
  await expect(page.getByTestId('sample-banner')).toHaveCount(0)
  await expect(page.getByTestId('stat-card').filter({ hasText: /^Value at Risk, 95 Percent/ })).toContainText(/-?\d+(\.\d+)?%/)
  await traces(plot(page).first())
})
