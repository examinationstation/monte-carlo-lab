import { expect, test, type Page } from '@playwright/test'

/** Opens the form's Advanced disclosure (dates, source, seed, quasi Monte Carlo, price levels) when it is closed. */
async function openAdvanced(page: Page) {
  const b = page.getByRole('button', { name: /Advanced/ })
  if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click()
}

const EXPECTED_POINTS = 300 * 253 + 299

const chartState = (page: Page) =>
  page.evaluate(() => {
    const el = document.querySelector('.js-plotly-plot') as (HTMLElement & { data?: { type?: string; x?: ArrayLike<unknown> }[] }) | null
    const t = el?.data?.[0]
    return {
      exists: !!el,
      type: t?.type ?? null,
      points: t?.x ? t.x.length : 0,
      canvases: el ? el.querySelectorAll('canvas').length : 0,
    }
  })

/** Click Run and return ms until a scattergl trace with a canvas is on screen. */
async function runAndTimeFirstChart(page: Page): Promise<number> {
  const run = page.getByRole('button', { name: 'Run', exact: true })
  const t0 = Date.now()
  await run.click()
  await page.waitForFunction(() => {
    const el = document.querySelector('.js-plotly-plot') as (HTMLElement & { data?: { type?: string }[] }) | null
    return !!el && el.data?.[0]?.type === 'scattergl' && el.querySelectorAll('canvas').length > 0
  }, undefined, { timeout: 30_000 })
  return Date.now() - t0
}

test('SPY GBM fan renders from real data', async ({ page }) => {
  await page.goto('/#/simulate')
  await expect(page.getByText('Research and education tool. Not investment advice.')).toBeVisible()

  // Paths slider and symbol are left at their defaults.
  const warm = await runAndTimeFirstChart(page)
  await expect(page.getByText('Value at Risk, 95 Percent', { exact: true })).toBeVisible({ timeout: 30_000 })
  console.log(`[e2e] warm-up first-chart ms: ${warm}`)

  const second = await runAndTimeFirstChart(page)
  console.log(`[e2e] measured first-chart ms: ${second}`)

  const varCard = page.getByTestId('stat-card').filter({ hasText: /^Value at Risk, 95 Percent/ })
  await expect(varCard).toBeVisible()
  await expect(varCard).toContainText(/-?\d+(\.\d+)?%/)

  await expect(page.locator('.js-plotly-plot')).toHaveCount(1)
  // The path cloud has an intro animation; wait until the full trace is in.
  await expect
    .poll(async () => (await chartState(page)).points, { timeout: 15_000 })
    .toBe(EXPECTED_POINTS)
  const st = await chartState(page)
  expect(st.type).toBe('scattergl')
  expect(st.canvases).toBeGreaterThan(0)

  await expect(page.getByTestId('sample-banner')).toHaveCount(0)
  await expect(page.getByText('SAMPLE DATA: synthetic series')).toHaveCount(0)

  await page.screenshot({ path: 'test-results/e2e-fan.png', fullPage: true })

  // Live network call: strict only when E2E_STRICT_PERF=1, otherwise soft (annotation + warning).
  if (process.env.E2E_STRICT_PERF === '1') {
    expect(second, `warm first-chart took ${second} ms`).toBeLessThan(2000)
  } else if (second >= 2000) {
    const msg = `warm first-chart ${second} ms >= 2000 ms (soft; set E2E_STRICT_PERF=1 to enforce)`
    console.warn(`[e2e] WARNING: ${msg}`)
    test.info().annotations.push({ type: 'perf-warning', description: msg })
  }
})

test('bad symbol shows error', async ({ page }) => {
  await page.goto('/#/simulate')
  await page.getByLabel('Symbol').fill('ZZZZZZZZZZ9')
  await openAdvanced(page)
  await page.getByLabel('Source').selectOption('yfinance')
  await page.getByRole('button', { name: 'Run', exact: true }).click()

  const panel = page.getByRole('alert').filter({ hasText: 'Simulation failed' })
  await expect(panel).toBeVisible({ timeout: 30_000 })
  await expect(panel.getByRole('button', { name: 'Retry' })).toBeVisible()
  console.log(`[e2e] error message: ${(await panel.innerText()).replace(/\s+/g, ' ')}`)
})

test('sample source shows SAMPLE banner', async ({ page }) => {
  await page.goto('/#/simulate')
  await openAdvanced(page)
  await page.getByLabel('Source').selectOption('sample')
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(page.getByTestId('sample-banner')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('SAMPLE DATA: synthetic series')).toBeVisible()
})
