import type { Page } from '@playwright/test'
import { backtestSetup, expect, goHash, openView, runCompare, runForecast, runOptimiser, runSimulate, test, view, type ViewId } from './screens/_helpers'

// Regression: leaving (or rapidly toggling) a view with a live gl3d chart used to throw the uncaught page error
// "Cannot read properties of null (reading 'gl')" from Plotly's context-loss recovery loop. The `test` fixture in
// _helpers fails any test that logs a console error or page error, so every step below asserts "no pageerror".

const THREE_D = /3D|terrain|surface|Return|Quantile|band|scatter/i

/** Switch every enabled 3D-looking radio in the active view to its 3D side. */
async function to3d(page: Page, id: ViewId) {
  const radios = view(page, id).getByRole('radio', { name: THREE_D })
  for (let i = 0; i < (await radios.count()); i++) {
    const r = radios.nth(i)
    const name = (await r.innerText()).trim()
    if (/^2D/.test(name) || !(await r.isEnabled()) || (await r.getAttribute('aria-checked')) === 'true') continue
    await r.click()
    await page.waitForTimeout(1200)
  }
}

/** Leave the view and come back several times, quickly and slowly, with the 3D chart showing. */
async function flip(page: Page, id: ViewId) {
  for (let i = 0; i < 4; i++) {
    await goHash(page, 'console')
    await page.waitForTimeout(100)
    await goHash(page, id)
    await page.waitForTimeout(100)
  }
  await goHash(page, 'console')
  await page.waitForTimeout(1200)
  await goHash(page, id)
  await page.waitForTimeout(800)
  await expect(page.locator(`[data-view="${id}"]`)).toBeVisible()
}

/** Rapid 2D <-> 3D toggling right before leaving (the case that crashed). */
async function mash(page: Page, id: ViewId) {
  const radios = view(page, id).getByRole('radio')
  const n = await radios.count()
  for (let k = 0; k < 3; k++) {
    for (let i = 0; i < n; i++) {
      const r = radios.nth(i)
      if (await r.isEnabled()) await r.click({ timeout: 2000 }).catch(() => undefined)
      await page.waitForTimeout(120)
    }
  }
}

/** Toggle to 3D, mash the toggles, then leave and return several times. */
async function stress(page: Page, id: ViewId) {
  await to3d(page, id)
  await mash(page, id)
  await to3d(page, id)
  await flip(page, id)
}

test('Home terrain', async ({ page }) => {
  await openView(page, 'home')
  await expect(page.getByTestId('terrain-chart')).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(3000)
  await flip(page, 'home')
})

test('Path Fan cloud + terrain, then Distribution surface', async ({ page }) => {
  test.setTimeout(180_000)
  await openView(page, 'simulate')
  await runSimulate(page)
  await stress(page, 'simulate')
  await goHash(page, 'distribution')
  await stress(page, 'distribution')
})

test('Engine Compare calibration map', async ({ page }) => {
  test.setTimeout(240_000)
  await openView(page, 'compare')
  await runCompare(page)
  const c = view(page, 'compare')
  await c.getByRole('button', { name: 'Run calibration' }).click()
  await expect(c.getByTestId('calibration-card')).toBeVisible({ timeout: 150_000 })
  await stress(page, 'compare')
})

test('Regime 3D scatter', async ({ page }) => {
  test.setTimeout(180_000)
  await openView(page, 'simulate')
  await runSimulate(page, { engine: 'hmm' })
  await goHash(page, 'regime')
  await stress(page, 'regime')
})

test('Forecast quantile fan', async ({ page }) => {
  test.setTimeout(240_000)
  await openView(page, 'forecast')
  await runForecast(page)
  await stress(page, 'forecast')
})

test('Optimiser surface', async ({ page }) => {
  test.setTimeout(240_000)
  await openView(page, 'optimiser')
  await runOptimiser(page)
  await stress(page, 'optimiser')
})

test('Backtest equity-band terrain', async ({ page }) => {
  test.setTimeout(300_000)
  await openView(page, 'backtest')
  const b = await backtestSetup(page, { strategy: 'sma_cross', mode: 'mc_paths' })
  await b.getByRole('button', { name: 'Run backtest' }).click()
  await expect(b.getByTestId('bt-results')).toBeVisible({ timeout: 200_000 })
  await stress(page, 'backtest')
})
