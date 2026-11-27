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

test('Home terrain auto-orbits, and the Pause button stops it', async ({ page }) => {
  test.setTimeout(90_000)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/#/home')
  const home = view(page, 'home')
  await expect(home.getByTestId('terrain-chart')).toBeVisible({ timeout: 30_000 })
  const eye = () =>
    page.evaluate(() => {
      const g = document.querySelector('[data-view="home"] .js-plotly-plot') as (HTMLElement & { layout?: { scene?: { camera?: { eye?: unknown } } } }) | null
      return JSON.stringify(g?.layout?.scene?.camera?.eye ?? null)
    })
  await expect.poll(eye, { timeout: 20_000 }).not.toBe('null')
  const a = await eye()
  await expect.poll(eye, { timeout: 8_000 }).not.toBe(a) // it turns by itself
  await home.getByRole('button', { name: 'Pause automatic rotation' }).click()
  await expect(home.getByRole('button', { name: 'Play automatic rotation' })).toBeVisible()
  await page.waitForTimeout(400)
  const frozen = await eye()
  await page.waitForTimeout(1200)
  expect(await eye()).toBe(frozen)
})

test('Home terrain: after a drag the orbit resumes from where the user left it (no snap back)', async ({ page }) => {
  test.setTimeout(90_000)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/#/home')
  const home = view(page, 'home')
  const chart = home.getByTestId('terrain-chart')
  await expect(chart).toBeVisible({ timeout: 30_000 })
  const eye = () =>
    page.evaluate(() => {
      const g = document.querySelector('[data-view="home"] .js-plotly-plot') as (HTMLElement & { _fullLayout?: { scene?: { _scene?: { getCamera?: () => { eye?: { x: number; y: number; z: number } } } } } }) | null
      // the live camera: a drag moves it without writing layout.scene.camera
      return g?._fullLayout?.scene?._scene?.getCamera?.()?.eye ?? null
    })
  const az = (e: { x: number; y: number }) => (Math.atan2(e.y, e.x) * 180) / Math.PI
  const diff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180)
  await expect.poll(eye, { timeout: 20_000 }).not.toBeNull()
  const box = (await chart.boundingBox())!
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  // Wait until the scene is live (the orbit has turned it at least once) before dragging: a drag during the
  // first frames, while the view is still entering, is ignored by the scene.
  const first = JSON.stringify(await eye())
  await expect.poll(async () => JSON.stringify(await eye()), { timeout: 10_000 }).not.toBe(first)
  await page.waitForTimeout(400)
  const before = (await eye())!
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx + 220, cy + 20, { steps: 15 })
  await page.mouse.up()
  await page.waitForTimeout(500)
  const dragged = (await eye())!
  expect(Math.hypot(dragged.x - before.x, dragged.y - before.y, dragged.z - before.z), 'the drag really moved the camera').toBeGreaterThan(0.1)
  // leave the chart so the orbit resumes, then wait
  await page.mouse.move(box.x - 60, box.y + 10)
  await page.waitForTimeout(2000)
  const after = (await eye())!
  // 8 deg/s for ~2 s is about 16 degrees; a snap back to the pre-drag angle would be far larger
  expect(diff(az(after), az(dragged))).toBeLessThan(35)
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
