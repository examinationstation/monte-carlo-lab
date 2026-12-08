import { clickRun, expect, openAdvanced, runBtn, setField, test, view } from './screens/_helpers'
import type { Page } from '@playwright/test'

const sim = (page: Page) => view(page, 'simulate')

/** The first Plotly chart of the Simulate chart card: trace type, point count and canvas count. */
const chartState = (page: Page) =>
  page.evaluate(() => {
    const el = document.querySelector('[data-testid="sim-chart"] .js-plotly-plot') as (HTMLElement & { data?: { type?: string; x?: ArrayLike<unknown> }[] }) | null
    const types = (el?.data ?? []).map((t) => t.type ?? 'scatter')
    return {
      exists: !!el,
      types,
      points: (el?.data ?? []).reduce((n, t) => n + (t.x ? t.x.length : 0), 0),
      canvases: el ? el.querySelectorAll('canvas').length : 0,
    }
  })

/** Click Run and wait for the run's response; returns ms from click until the chart shows a drawn plot. */
async function runAndWaitForChart(page: Page): Promise<number> {
  const t0 = Date.now()
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/simulate') && r.request().method() === 'POST', { timeout: 60_000 }),
    clickRun(page),
  ])
  expect(resp.status()).toBe(200)
  await expect.poll(async () => (await chartState(page)).points, { timeout: 30_000 }).toBeGreaterThan(0)
  return Date.now() - t0
}

test('SPY GBM runs from real data: fan, then paths on WebGL', async ({ page }) => {
  await page.goto('/#/simulate')
  await expect(page.getByText('Research and education tool. Not investment advice.')).toBeVisible()
  await runAndWaitForChart(page) // warm up (first run loads the data and the chart chunk)
  const ms = await runAndWaitForChart(page)
  console.log(`[e2e] measured run-to-first-chart ms: ${ms}`)

  const s = sim(page)
  await expect(s.getByTestId('stat-card')).toHaveCount(4)
  const varCard = s.getByTestId('stat-card').filter({ hasText: /^Value at risk \(95%\)/ })
  await expect(varCard).toContainText(/-?\d+(\.\d+)?%/)
  await expect(s.getByTestId('sim-chart').locator('.js-plotly-plot')).toHaveCount(1)
  await expect(s.getByTestId('sample-banner')).toHaveCount(0)
  await expect(page.getByText('SAMPLE DATA: synthetic series')).toHaveCount(0)

  // Fan view is the default; the Paths view keeps scattergl (WebGL) for the path cloud.
  await expect(s.getByRole('radiogroup', { name: 'Chart view' })).toBeVisible()
  await expect(s.getByRole('radio', { name: 'Fan', exact: true })).toBeChecked()
  await s.getByRole('radio', { name: 'Paths', exact: true }).click()
  await expect.poll(async () => (await chartState(page)).types.includes('scattergl'), { timeout: 20_000 }).toBe(true)
  expect((await chartState(page)).canvases).toBeGreaterThan(0)
  await s.getByRole('radio', { name: 'Fan', exact: true }).click()
  await expect.poll(async () => (await chartState(page)).types.includes('scattergl'), { timeout: 20_000 }).toBe(false)

  if (process.env.E2E_STRICT_PERF === '1') expect(ms, `warm run-to-chart took ${ms} ms`).toBeLessThan(2000)
  else if (ms >= 2000) test.info().annotations.push({ type: 'perf-warning', description: `warm run-to-chart ${ms} ms >= 2000 ms (soft)` })
})

test('bad symbol shows error', async ({ page, allowConsole }) => {
  // The failed request is deliberate: the browser logs the 404 of POST /api/simulate itself (not an app message).
  allowConsole.push(/Failed to load resource: the server responded with a status of 404/)
  await page.goto('/#/simulate')
  await page.getByLabel('Symbol', { exact: true }).fill('ZZZZZZZZZZ9')
  await openAdvanced(sim(page))
  await page.getByLabel('Source', { exact: true }).selectOption('yfinance')
  await runBtn(page).click()

  const panel = page.getByRole('alert').filter({ hasText: 'Simulation failed' })
  await expect(panel).toBeVisible({ timeout: 30_000 })
  await expect(panel.getByRole('button', { name: 'Retry' })).toBeVisible()
  console.log(`[e2e] error message: ${(await panel.innerText()).replace(/\s+/g, ' ')}`)
})

test('sample source shows SAMPLE banner', async ({ page }) => {
  await page.goto('/#/simulate')
  await openAdvanced(sim(page))
  await page.getByLabel('Source', { exact: true }).selectOption('sample')
  await runBtn(page).click()
  await expect(page.getByTestId('sample-banner')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('SAMPLE DATA: synthetic series')).toBeVisible()
})

const texts = async (page: Page) => ({
  stats: await sim(page).getByTestId('stat-card').allInnerTexts(),
  below: await sim(page).getByTestId('prob-below-start').innerText(),
  median: await sim(page).getByTestId('stat-card').first().innerText(),
  chart: await sim(page).getByTestId('chart-readout').innerText(),
})

test('changing Drift and committing sends exactly one POST and updates the chart, the stat cards and the histogram', async ({ page }) => {
  test.setTimeout(120_000)
  const posts: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && /\/api\/simulate(\?|$)/.test(r.url())) posts.push(r.postData() ?? '')
  })
  await page.goto('/#/simulate')
  const s = sim(page)
  await runAndWaitForChart(page)
  await expect(s.getByRole('switch', { name: 'Auto update' })).toBeChecked()
  await expect(s.getByTestId('stat-card')).toHaveCount(4)
  await expect(s.getByTestId('prob-below-start')).toContainText('%')
  await expect(s.getByText('Chance to end at or below start')).toBeVisible()
  expect(posts).toHaveLength(1)
  const before = await texts(page)
  const figBefore = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="sim-chart"] .js-plotly-plot') as (HTMLElement & { data?: { y?: ArrayLike<number> }[] }) | null
    return JSON.stringify((el?.data ?? []).map((t) => Array.from(t.y ?? []).slice(-3)))
  })

  // The drift slider and field are two controls with one name.
  const slider = s.getByRole('slider', { name: 'Drift', exact: true })
  const field = s.getByRole('spinbutton', { name: 'Drift', exact: true })
  await expect(slider).toBeEnabled()
  const current = Number(await field.inputValue())
  const next = current + 40

  // Typing is a live change, not a commit: nothing is sent until Enter.
  await field.fill(String(next))
  await page.waitForTimeout(700)
  expect(posts, 'no POST while typing, before the commit').toHaveLength(1)
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/simulate') && r.request().method() === 'POST', { timeout: 60_000 }),
    field.press('Enter'),
  ])
  expect(resp.status()).toBe(200)
  await expect.poll(() => posts.length, { timeout: 15_000 }).toBe(2)
  await expect(s.getByTestId('chart-readout')).not.toHaveText(before.chart, { timeout: 30_000 })
  await expect.poll(async () => (await texts(page)).median, { timeout: 30_000 }).not.toBe(before.median)
  await page.waitForTimeout(1500) // nothing else is sent after the one re run
  expect(posts, 'exactly one POST for the commit').toHaveLength(2)

  const body = JSON.parse(posts[1]) as { engine_params?: Record<string, number> }
  expect(Object.keys(body.engine_params ?? {})).toContain('mu')
  const after = await texts(page)
  expect(after.stats).not.toEqual(before.stats)
  expect(after.below, 'histogram readout "chance to end at or below start" changed').not.toBe(before.below)
  const figAfter = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="sim-chart"] .js-plotly-plot') as (HTMLElement & { data?: { y?: ArrayLike<number> }[] }) | null
    return JSON.stringify((el?.data ?? []).map((t) => Array.from(t.y ?? []).slice(-3)))
  })
  expect(figAfter, 'chart traces changed').not.toBe(figBefore)

  // Auto update off: a commit marks the inputs stale and sends nothing.
  await s.getByRole('switch', { name: 'Auto update' }).click()
  await setField(s, 'Drift', next + 10)
  await page.waitForTimeout(900)
  expect(posts).toHaveLength(2)
  await expect(s.getByTestId('stale-chip')).toBeVisible()
})

// Wave 14 (intended change, brief "Live update"): runs of at most LIVE_CELLS = 2,520,000 cells (paths x horizon) re run live
// while a slider is dragged. Above that the old rule holds: nothing is sent until release. This test uses 15,000 paths x 252 (3.78M cells, still under BIG_CELLS = 5M so the release re runs).
test('dragging the Drift slider on a large run (over 2.52M cells) sends no request until release', async ({ page }) => {
  test.setTimeout(120_000)
  let posts = 0
  page.on('request', (r) => {
    if (r.method() === 'POST' && /\/api\/simulate(\?|$)/.test(r.url())) posts++
  })
  await page.goto('/#/simulate')
  const s = sim(page)
  await setField(s, 'Number of paths', 15_000)
  await runAndWaitForChart(page)
  expect(posts).toBe(1)
  const slider = s.getByTestId('slider-drift-range')
  await expect(slider).toBeEnabled()
  await slider.scrollIntoViewIfNeeded()
  const box = (await slider.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2, { steps: 12 })
  await page.waitForTimeout(900)
  expect(posts, 'no POST while dragging a large run').toBe(1)
  await page.mouse.up()
  await expect.poll(() => posts, { timeout: 30_000 }).toBe(2)
  await page.waitForTimeout(1200)
  expect(posts).toBe(2)
})

test('dragging the Drift slider on a small run re runs live (debounced), and releasing settles with no extra storm', async ({ page }) => {
  test.setTimeout(90_000)
  let posts = 0
  page.on('request', (r) => {
    if (r.method() === 'POST' && /\/api\/simulate(\?|$)/.test(r.url())) posts++
  })
  await page.goto('/#/simulate')
  const s = sim(page)
  await runAndWaitForChart(page)
  expect(posts).toBe(1)
  const slider = s.getByTestId('slider-drift-range')
  await expect(slider).toBeEnabled()
  await slider.scrollIntoViewIfNeeded()
  const box = (await slider.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2, { steps: 12 })
  await expect.poll(() => posts, { timeout: 15_000, message: 'a live POST during the drag' }).toBeGreaterThanOrEqual(2)
  await page.mouse.up()
  await page.waitForTimeout(2500)
  const settled = posts
  await page.waitForTimeout(1500)
  expect(posts, 'no more requests after the drag settled').toBe(settled)
  expect(settled, 'debounced, not one request per pointer move').toBeLessThanOrEqual(5)
})

test('keyboard only: Tab reaches the chart and ArrowRight shows the tooltip and readout', async ({ page }) => {
  await page.goto('/#/simulate')
  const s = sim(page)
  await runAndWaitForChart(page)
  const chart = s.getByRole('group', { name: /Simulation chart/ })
  await expect(chart).toBeVisible()
  await expect(s.getByTestId('chart-tooltip')).toBeHidden()

  // Tab from the Run button forward until the chart group has focus (no mouse).
  await runBtn(page).focus()
  let reached = false
  for (let i = 0; i < 40 && !reached; i++) {
    await page.keyboard.press('Tab')
    reached = await chart.evaluate((el) => el === document.activeElement)
  }
  expect(reached, 'Tab reaches the chart').toBe(true)
  const idle = await s.getByTestId('chart-readout').innerText()
  await page.keyboard.press('ArrowRight')
  const tip = s.getByTestId('chart-tooltip')
  await expect(tip).toBeVisible()
  await expect(tip.getByText(/median/i).first()).toBeVisible()
  await expect(tip.getByText(/\$\d/)).toHaveCount(5) // five percentile rows
  const first = await s.getByTestId('chart-readout').innerText()
  expect(first).not.toBe(idle)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(s.getByTestId('chart-readout')).not.toHaveText(first)
  await page.keyboard.press('Escape')
  await expect(tip).toBeHidden()
})

// Regression: fitted values like 14.9 once failed native step validation (step=0.5) and blocked the Run submit; fixed with step="any".
test('the Run button starts a second run after a result', async ({ page }) => {
  test.setTimeout(60_000)
  await page.goto('/#/simulate')
  await runBtn(page).click()
  await expect(sim(page).getByTestId('stat-card')).toHaveCount(4, { timeout: 30_000 })
  const resp = page.waitForResponse((r) => r.url().includes('/api/simulate') && r.request().method() === 'POST', { timeout: 8_000 })
  await runBtn(page).focus()
  await page.keyboard.press('Enter')
  expect((await resp).status()).toBe(200)
})

// APP BUG (Wave 14c): Ctrl+Enter is documented to run from anywhere, but Slider.tsx (number field) and SymbolPicker.tsx call
// preventDefault on every Enter keydown, Ctrl+Enter included, and state/shortcuts.ts ignores defaultPrevented events.
// Repro: edit Number of paths, press Enter, then Ctrl+Enter: no request is sent. Remove test.fail when fixed.
test.fail('Ctrl+Enter runs the simulation while a number field has focus (app bug: Enter handler swallows it)', async ({ page }) => {
  test.setTimeout(30_000)
  await page.goto('/#/simulate')
  const field = sim(page).getByRole('spinbutton', { name: 'Number of paths', exact: true })
  await field.fill('1000')
  await field.press('Enter') // commits the value; focus stays in the field
  const resp = page.waitForResponse((r) => r.url().includes('/api/simulate') && r.request().method() === 'POST', { timeout: 8_000 })
  await field.press('Control+Enter')
  expect((await resp).status()).toBe(200)
})
