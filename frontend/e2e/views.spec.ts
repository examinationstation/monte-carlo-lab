import fs from 'node:fs'
import path from 'node:path'
import type { Page } from '@playwright/test'
import {
  fillGrid,
  NAV_GROUP, VIEW_IDS, activeNav, backendReady, expect, expectPlots, goHash, navTo, openAdvanced, openView, runCompare, runForecast, runOptimiser,
  runSimulate, test, view, type ViewId,
} from './screens/_helpers'

const LABELS: Record<ViewId, string> = {
  home: 'Home', simulate: 'Path Fan', distribution: 'Distribution', compare: 'Engine Compare', forecast: 'Forecast Lab', backtest: 'Backtest Studio',
  optimiser: 'Optimiser', regime: 'Regime', convergence: 'Convergence', gallery: 'Gallery', history: 'Run History', console: 'Console',
}

/** What each view shows before anything has been run. */
async function expectEmptyState(page: Page, id: ViewId) {
  const v = view(page, id)
  switch (id) {
    case 'home': return expect(v.getByTestId('home-terrain')).toBeVisible()
    case 'simulate': return expect(v.getByTestId('sim-empty')).toBeVisible()
    case 'distribution': return expect(v.getByText('No simulation yet')).toBeVisible()
    case 'compare': return expect(v.getByText('Nothing to compare yet')).toBeVisible()
    case 'forecast': return expect(v.getByText('No forecast yet')).toBeVisible()
    case 'backtest': return expect(v.getByText('No backtest yet')).toBeVisible()
    case 'optimiser': return expect(v.getByText('No optimisation yet')).toBeVisible()
    case 'regime': return expect(v.getByText('No simulation yet')).toBeVisible()
    case 'convergence': return expect(v.getByText('No simulation yet')).toBeVisible()
    case 'gallery': return expect(v.getByRole('heading', { level: 1, name: 'Gallery' })).toBeVisible()
    case 'history':
      await expect(v.getByRole('heading', { name: 'Run History' })).toBeVisible()
      // Empty when the store has no runs; otherwise the table is the "state" and a non-matching search gives the empty message.
      await v.getByLabel('Search symbol').fill('ZZZZ-NONE')
      return expect(v.getByText(/No saved runs yet|No runs match this filter/)).toBeVisible()
    case 'console':
      return expect(v.getByTestId('wave-progress')).toBeVisible()
  }
}

for (const id of VIEW_IDS) {
  test(`view ${id}: loads by hash, empty state, no console errors`, async ({ page }) => {
    await openView(page, id)
    await expectEmptyState(page, id)
    // Only the active view carries data-view.
    await expect(page.locator('[data-view]')).toHaveCount(1)
    // Wave 10: the bar highlights the view's group (Home and Gallery are links), and the menu card is the current page.
    await expect(activeNav(page)).toHaveText(NAV_GROUP[id] ?? LABELS[id])
  })
}

test('view intro: loads by hash, heading and illustration label visible, no console errors', async ({ page }) => {
  await backendReady(page)
  await page.goto('/#/intro')
  const v = page.locator('[data-view="intro"]')
  await expect(v).toBeVisible()
  await expect(v.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(v.getByTestId('intro-illustration-note')).toContainText('Illustration, not market data')
  await expect(page.locator('[data-view]')).toHaveCount(1)
})

test('the bare URL lands on Home', async ({ page }) => {
  await backendReady(page)
  await page.goto('/')
  await expect(view(page, 'home')).toBeVisible()
})

test('every view loads by nav click', async ({ page }) => {
  await openView(page, 'simulate')
  for (const id of VIEW_IDS) {
    await navTo(page, id, LABELS[id])
    await expect(view(page, id)).toBeVisible()
    await expect(page).toHaveURL(new RegExp(`#/${id}$`))
  }
  await navTo(page, 'home', 'Home')
  await expect(view(page, 'home')).toBeVisible()
})

test.describe('after a GBM simulation', () => {
  test('Distribution, Convergence, Regime, 3D cloud', async ({ page }) => {
    test.slow()
    await openView(page, 'simulate')
    await runSimulate(page)

    // 3D cloud: a WebGL canvas, or the honest "needs WebGL" message.
    const sim = view(page, 'simulate')
    await sim.getByRole('radio', { name: '3D', exact: true }).click()
    const cloud = sim.getByTestId('path-cloud')
    await expect(cloud).toBeVisible({ timeout: 20_000 })
    await expect
      .poll(
        async () => (await cloud.locator('canvas').count()) > 0 || (await cloud.getByText(/needs WebGL/).count()) > 0,
        { timeout: 20_000 },
      )
      .toBe(true)
    await sim.getByRole('radio', { name: '2D fan' }).click()

    // Distribution: histogram plus VaR cards.
    await goHash(page, 'distribution')
    const dist = view(page, 'distribution')
    await expectPlots(dist)
    for (const label of [/^Value at Risk 95\.0% price/, /^Value at Risk 95\.0% loss/, /^Expected Shortfall 95\.0% price/, /^Expected Shortfall 95\.0% loss/]) {
      await expect(dist.getByText(label).first()).toBeVisible()
    }
    await expect(dist.getByTestId('api-reference')).toContainText('Value at Risk 95')

    // Convergence: SE chart.
    await goHash(page, 'convergence')
    const conv = view(page, 'convergence')
    const se = conv.getByRole('region', { name: /^Standard error by paths/ })
    await expect(se).toBeVisible()
    await expectPlots(se)

    // Regime: GBM has no regimes, so it offers Run HMM; the chart renders after it.
    await goHash(page, 'regime')
    const reg = view(page, 'regime')
    await expect(reg.getByText('The last run did not use the Hidden Markov Regimes engine')).toBeVisible()
    const [resp] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/simulate') && r.request().method() === 'POST', { timeout: 90_000 }),
      reg.getByRole('button', { name: /^Run Hidden Markov Regimes on/ }).click(),
    ])
    expect(resp.status()).toBe(200)
    await expect(reg.getByTestId('regime-view')).toBeVisible({ timeout: 30_000 })
    await expectPlots(reg.getByRole('region', { name: 'Price by regime' }))
    await expect(reg.getByTestId('state-row').first()).toBeVisible()
    await expect(reg.getByRole('button', { name: 'Run the regimes again' })).toBeVisible()
  })

  test('results survive switching away and back', async ({ page }) => {
    await openView(page, 'simulate')
    await runSimulate(page)
    const before = await view(page, 'simulate').getByTestId('meta-line').innerText()
    await goHash(page, 'distribution')
    await goHash(page, 'console')
    await goHash(page, 'simulate')
    await expect(view(page, 'simulate').getByTestId('stat-card')).toHaveCount(8)
    await expect(view(page, 'simulate').getByTestId('meta-line')).toHaveText(before)
    await expectPlots(view(page, 'simulate'))
    // Distribution keeps its result (no empty state) after the round trip.
    await goHash(page, 'distribution')
    await expect(view(page, 'distribution').getByText('No simulation yet')).toHaveCount(0)
    await expectPlots(view(page, 'distribution'))
  })
})

test('Engine Compare: gbm + merton renders the table with 2 rows', async ({ page }) => {
  await openView(page, 'compare')
  await runCompare(page)
  const c = view(page, 'compare')
  await expect(c.getByTestId('tail-table')).toBeVisible()
  await expect(c.getByTestId('tail-row')).toHaveCount(2)
  await expectPlots(c)
})

test('Forecast Lab: random_walk + drift renders leaderboard and PIT', async ({ page }) => {
  test.slow()
  await openView(page, 'forecast')
  await runForecast(page)
  const f = view(page, 'forecast')
  await expect(f.getByTestId('leaderboard')).toBeVisible()
  await expect(f.getByTestId('leaderboard').locator('tbody tr')).toHaveCount(2)
  const pit = f.getByRole('region', { name: 'PIT histogram' })
  await expect(pit).toBeVisible()
  await expectPlots(pit)
})

test('Optimiser: sma_cross 2x2 grid renders heatmap and plateau verdict', async ({ page }) => {
  test.slow()
  await openView(page, 'optimiser')
  await runOptimiser(page)
  const o = view(page, 'optimiser')
  await expect(o.getByTestId('plateau-verdict')).toBeVisible()
  await expect(o.getByTestId('verdict-label')).toHaveText(/Plateau|spike|Undefined/)
  const surface = o.getByTestId('surface-chart')
  await expect(surface).toBeVisible()
  await expectPlots(surface)
  await expect(surface).toHaveAttribute('data-mode', /.+/)
  const types = await surface.locator('.js-plotly-plot').first().evaluate((e: any) => (e.data as any[]).map((t) => t.type))
  expect(types).toContain('heatmap')
})

test('History lists the runs just made and diffs two', async ({ page }) => {
  await openView(page, 'simulate')
  const ids: string[] = []
  const sim = view(page, 'simulate')
  for (const seed of [11, 12]) {
    const [resp] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/simulate') && r.request().method() === 'POST', { timeout: 60_000 }),
      (async () => {
        if (ids.length === 0) {
          await openAdvanced(sim)
          await sim.locator('#cb-start').fill('2016-01-01')
          await sim.locator('#cb-end').fill('2026-01-01')
          await sim.getByLabel('Number of paths').fill('0')
        }
        await openAdvanced(sim)
        await sim.locator('#cb-seed').fill(String(seed))
        await sim.getByRole('button', { name: 'Run', exact: true }).click()
      })(),
    ])
    expect(resp.status()).toBe(200)
    ids.push((await resp.json()).run_id)
    await expect(sim.getByTestId('stat-card')).toHaveCount(8)
  }
  expect(new Set(ids).size).toBe(2)

  await goHash(page, 'history')
  const h = view(page, 'history')
  await h.getByLabel('Kind').selectOption('simulate')
  for (const id of ids) await expect(h.getByRole('button', { name: `Open ${id}` })).toBeVisible()

  await h.getByRole('checkbox', { name: `Select ${ids[0]} for diff` }).check()
  await h.getByRole('checkbox', { name: `Select ${ids[1]} for diff` }).check()
  await expect(h.getByTestId('diff-count')).toHaveText('2 of 2 selected for diff')
  await h.getByRole('button', { name: 'Compare selected' }).click()
  const diff = h.getByTestId('run-diff')
  await expect(diff).toBeVisible()
  await expect(diff).toContainText(/seed/i)
  await expect(diff.getByLabel('differs').first()).toBeVisible()

  await h.getByRole('button', { name: `Open ${ids[0]}` }).click()
  await expect(h.getByTestId('run-detail')).toBeVisible()
})

test('Console shows the waves table', async ({ page }) => {
  await openView(page, 'console')
  const c = view(page, 'console')
  const waves = c.getByRole('region', { name: 'Wave status' })
  await expect(waves).toBeVisible()
  await expect(waves.getByRole('table')).toBeVisible()
  await expect(waves.getByRole('columnheader', { name: 'Wave' })).toBeVisible()
  expect(await waves.getByRole('row').count()).toBeGreaterThan(1)
  await expect(c.getByTestId('wave-progress')).toContainText(/\d+ of \d+ waves done/)
})

test('keyboard: Alt+5 goes to backtest, ? opens help, Esc closes it, Ctrl+K palette jumps', async ({ page }) => {
  await openView(page, 'simulate')
  await page.locator('body').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Alt+5')
  await expect(view(page, 'backtest')).toBeVisible()
  await expect(page).toHaveURL(/#\/backtest$/)

  await page.keyboard.press('?')
  const dlg = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await expect(dlg).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dlg).toHaveCount(0)

  await page.keyboard.press('Alt+0')
  await expect(view(page, 'console')).toBeVisible()
  await page.keyboard.press('Alt+1')
  await expect(view(page, 'simulate')).toBeVisible()

  await page.keyboard.press('Control+k')
  const pal = page.getByRole('dialog', { name: 'Command palette' })
  await expect(pal).toBeVisible()
  await pal.getByRole('combobox').fill('regime')
  await page.keyboard.press('Enter')
  await expect(view(page, 'regime')).toBeVisible()
})

test.describe('theme', () => {
test.use({ colorScheme: 'dark' }) // the first visit follows the OS preference
test('theme toggle switches data-theme and charts stay visible', async ({ page }) => {
  await openView(page, 'simulate')
  await runSimulate(page)
  const html = page.locator('html')
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await expectPlots(view(page, 'simulate'))
  await page.getByRole('button', { name: 'Toggle theme' }).click()
  await expect(html).toHaveAttribute('data-theme', 'light')
  await expectPlots(view(page, 'simulate'))
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  await page.getByRole('button', { name: 'Toggle theme' }).click()
  await expect(html).toHaveAttribute('data-theme', 'dark')
  const bg2 = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  expect(bg).not.toBe(bg2)
  await expectPlots(view(page, 'simulate'))
  // Charts on another view recolour too.
  await goHash(page, 'distribution')
  await page.getByRole('button', { name: 'Toggle theme' }).click()
  await expectPlots(view(page, 'distribution'))
})
})

test('375x812: no horizontal scroll on any view', async ({ page }) => {
  test.slow()
  await page.setViewportSize({ width: 375, height: 812 })
  await openView(page, 'simulate')
  const problems: string[] = []
  const overflow = async (id: string) => {
    // Plotly resizes on the next frame after a view becomes visible: give it up to 3 s to settle.
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth), { timeout: 3000 }).toBeLessThanOrEqual(375).catch(() => undefined)
    const r = await page.evaluate(() => {
      const w = document.documentElement.scrollWidth
      if (w <= 375) return { w, culprits: [] as string[] }
      const culprits = [...document.querySelectorAll('[data-view] *')]
        .filter((e) => e.getBoundingClientRect().right > 376 && !e.closest('[hidden]'))
        .filter((e) => ![...e.children].some((c) => c.getBoundingClientRect().right > 376))
        .slice(0, 4)
        .map((e) => `${e.tagName.toLowerCase()}${e.getAttribute('data-testid') ? `[${e.getAttribute('data-testid')}]` : ''}.${String(e.className).slice(0, 40)} right=${Math.round(e.getBoundingClientRect().right)}`)
      return { w, culprits }
    })
    if (r.w > 375) problems.push(`${id}: scrollWidth ${r.w}; ${r.culprits.join(' | ')}`)
  }
  // Empty states first.
  for (const id of VIEW_IDS) {
    await goHash(page, id)
    await overflow(`${id} (empty)`)
  }
  // Then with results where the view has them.
  await goHash(page, 'simulate')
  await runSimulate(page)
  await overflow('simulate (result)')
  await goHash(page, 'compare')
  await runCompare(page)
  await overflow('compare (result)')
  await goHash(page, 'forecast')
  await runForecast(page)
  await overflow('forecast (result)')
  await goHash(page, 'optimiser')
  await runOptimiser(page)
  await overflow('optimiser (result)')
  for (const id of VIEW_IDS) {
    await goHash(page, id)
    await overflow(`${id} (after runs)`)
  }
  // forecast/distribution overflows were fixed in the Wave 5 fix round; no view may overflow.
  expect(problems, 'horizontal overflow at 375 px').toEqual([])
})

// Full-page screenshots for review: SCREENSHOTS=1 npx playwright test views.spec.ts -g screenshots
test('screenshots: every view, dark and light', async ({ page }) => {
  test.skip(process.env.SCREENSHOTS !== '1', 'set SCREENSHOTS=1 to capture screenshots')
  test.setTimeout(420_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  const dir = path.resolve('e2e', 'screens')
  fs.mkdirSync(dir, { recursive: true })
  await openView(page, 'simulate')

  // Empty simulate shot, then populate everything.
  const log = (m: string) => fs.appendFileSync(path.resolve('test-results', 'shots-progress.log'), `${new Date().toISOString()} ${m}
`)
  fs.mkdirSync('test-results', { recursive: true })
  const shot = async (id: ViewId, theme: string) => {
    log(`shot ${id} ${theme}`)
    await goHash(page, id)
    await page.evaluate(() => window.dispatchEvent(new Event('resize')))
    const plots = view(page, id).locator('.js-plotly-plot')
    if ((await plots.count()) > 0) await expectPlots(view(page, id), 1)
    await page.screenshot({ path: path.join(dir, `${id}-${theme}.png`), fullPage: true })
  }
  log('simulate')
  await runSimulate(page)
  log('compare')
  await goHash(page, 'compare')
  await runCompare(page)
  log('forecast')
  await goHash(page, 'forecast')
  await runForecast(page)
  log('optimiser')
  await goHash(page, 'optimiser')
  await runOptimiser(page)
  log('backtest')
  await goHash(page, 'backtest')
  const b = view(page, 'backtest')
  await openAdvanced(b)
  await b.getByLabel('Start', { exact: true }).fill('2016-01-01')
  await b.getByLabel('End', { exact: true }).fill('2026-01-01')
  await b.getByLabel('Mode', { exact: true }).selectOption('cpcv')
  await fillGrid(b, { fast: [10, 20], slow: [100, 200] })
  await b.getByRole('button', { name: 'Run backtest' }).click()
  await expect(b.getByTestId('bt-results')).toBeVisible({ timeout: 120_000 })
  // Last, so the Regime view has an HMM run: Distribution / Convergence use it as the current simulation too.
  log('hmm')
  await goHash(page, 'simulate')
  await runSimulate(page, { engine: 'hmm' })
  await goHash(page, 'history')
  await expect(view(page, 'history').getByTestId('run-row').first()).toBeVisible()

  for (const theme of ['dark', 'light']) {
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    for (const id of VIEW_IDS) await shot(id, theme)
    if (theme === 'dark') await page.getByRole('button', { name: 'Toggle theme' }).click()
  }
  await backendReady(page)
})
