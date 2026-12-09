import type { Page } from '@playwright/test'
import { expect, clickRun, goHash, openView, runSimulate, test, view, type ViewId } from './screens/_helpers'

// Wave 13 retired every 3D chart (the gl3d.spec.ts regression for the Plotly 3D context-loss crash tested a feature that no
// longer exists). This replaces it: no view may create a 3D scene or offer a 2D/3D switch, while the 2D WebGL path chart
// (scattergl) still renders on Simulate.

const THREE_D_TYPES = ['surface', 'scatter3d', 'mesh3d', 'cone', 'volume', 'isosurface', 'streamtube']
const RETIRED_TESTIDS = ['home-terrain', 'terrain-chart', 'path-cloud', 'regime-cloud', 'panel-density-surface', 'density-surface', 'fan-3d', 'surface-chart', 'surface-plot']

/** True when any Plotly chart on the page has a 3D trace type or a 3D scene layout. */
const has3dScene = (page: Page) =>
  page.evaluate((types) => {
    const plots = Array.from(document.querySelectorAll('.js-plotly-plot')) as (HTMLElement & { data?: { type?: string }[]; layout?: Record<string, unknown> })[]
    return plots.some((p) => (p.data ?? []).some((t) => types.includes(t.type ?? '')) || (p.layout && 'scene' in p.layout))
  }, THREE_D_TYPES)

async function expectNo3d(page: Page, id: ViewId | 'home') {
  const v = view(page, id as ViewId)
  await expect(v).toBeVisible()
  expect(await has3dScene(page), `${id}: no 3D trace or scene`).toBe(false)
  await expect(page.locator('.scene-container, [data-scene]')).toHaveCount(0)
  for (const t of RETIRED_TESTIDS) await expect(page.getByTestId(t), `${id}: ${t} is gone`).toHaveCount(0)
  // No 2D / 3D switch and no camera controls.
  await expect(v.getByRole('radio', { name: /^(2D|3D)$/ })).toHaveCount(0)
  await expect(v.getByRole('button', { name: /camera|rotate|reset view/i })).toHaveCount(0)
}

test('Home has no terrain and no 3D scene', async ({ page }) => {
  await openView(page, 'home' as ViewId)
  await expectNo3d(page, 'home')
})

test('Simulate: paths draw on scattergl (2D WebGL) and nothing is 3D, also after leaving and returning', async ({ page }) => {
  test.setTimeout(180_000)
  await openView(page, 'simulate')
  await runSimulate(page)
  const s = view(page, 'simulate')
  await s.getByRole('radio', { name: 'Paths', exact: true }).click()
  await expect
    .poll(() => page.evaluate(() => {
      const el = document.querySelector('[data-testid="sim-chart"] .js-plotly-plot') as (HTMLElement & { data?: { type?: string }[] }) | null
      return !!el && (el.data ?? []).some((t) => t.type === 'scattergl') && el.querySelectorAll('canvas').length > 0
    }), { timeout: 20_000 })
    .toBe(true)
  await expectNo3d(page, 'simulate')
  // Quick view flips with the WebGL chart on screen: the old crash was "Cannot read properties of null (reading 'gl')".
  for (let i = 0; i < 4; i++) {
    await goHash(page, 'console')
    await page.waitForTimeout(100)
    await goHash(page, 'simulate')
    await page.waitForTimeout(100)
  }
  await expectNo3d(page, 'simulate')
  for (const id of ['distribution', 'convergence'] as const) {
    await goHash(page, id)
    await page.waitForTimeout(800)
    await expectNo3d(page, id)
  }
})

test('Regime (HMM run) has a 2D scatter and no 3D scene', async ({ page }) => {
  test.setTimeout(180_000)
  await openView(page, 'simulate')
  await runSimulate(page, { engine: 'hmm' })
  await goHash(page, 'regime')
  await expect(view(page, 'regime').getByTestId('regime-scatter')).toBeVisible({ timeout: 30_000 })
  await expectNo3d(page, 'regime')
})

test('Run button is the only thing that starts a run: Simulate stays 2D after a second run', async ({ page }) => {
  await openView(page, 'simulate')
  await runSimulate(page)
  const done = page.waitForResponse((r) => r.url().includes('/api/simulate') && r.request().method() === 'POST')
  await clickRun(page)
  await done
  await expectNo3d(page, 'simulate')
})
