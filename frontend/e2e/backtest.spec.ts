import { backtestSetup, expect, expectPlots, openView, test, view } from './screens/_helpers'

const GRID = '{"fast":[10,20],"slow":[100,200]}'

test.beforeEach(async ({ page }) => {
  await openView(page, 'backtest')
  // Dates live in the (closed by default) Advanced section.
  const adv = view(page, 'backtest').getByRole('button', { name: /Advanced/ })
  if ((await adv.getAttribute('aria-expanded')) !== 'true') await adv.click()
})

test('sma_cross cpcv shows PBO, DSR, the CPCV distribution and folds', async ({ page }) => {
  test.slow()
  const b = await backtestSetup(page, { strategy: 'sma_cross', mode: 'cpcv', modeParams: { param_grid: GRID } })
  await b.getByRole('button', { name: 'Run backtest' }).click()
  const res = b.getByTestId('bt-results')
  await expect(res).toBeVisible({ timeout: 120_000 })

  // PBO gauge + logit histogram, and a numeric PBO card.
  const pbo = res.getByTestId('sec-pbo')
  await expect(pbo).toBeVisible()
  await expectPlots(pbo)
  await expect(res.getByTestId('metric-grid').getByText(/^PBO/).first()).toBeVisible()
  await expect(res.getByTestId('metric-grid')).toContainText(/\d\.\d\d \((low|moderate|likely)/i)

  // DSR card is there (value or the honest "undefined" note).
  await expect(res.getByTestId('metric-grid').getByText(/^DSR/).first()).toBeVisible()

  // CPCV Sharpe distribution across paths.
  const dist = res.getByTestId('sec-dist')
  await expect(dist).toBeVisible()
  await expectPlots(dist)
  await expect(dist).toContainText(/CPCV/i)
  await expect(res.getByTestId('headline-period')).toContainText('cpcv')

  // Folds table with at least one row, and a train/test mini timeline.
  const folds = res.getByTestId('sec-folds')
  await expect(folds).toBeVisible()
  await expect(folds.getByRole('table', { name: 'Folds' })).toBeVisible()
  expect(await folds.getByRole('row').count()).toBeGreaterThan(1)
  await expect(folds.getByTestId('mini-timeline').first()).toBeVisible()
})

test('permutation run shows the null distribution and p-value', async ({ page }) => {
  test.slow()
  const b = await backtestSetup(page, { strategy: 'sma_cross', mode: 'permutation', modeParams: { n_perm: '100' } })
  await b.getByRole('button', { name: 'Run backtest' }).click()
  const res = b.getByTestId('bt-results')
  await expect(res).toBeVisible({ timeout: 120_000 })
  const dist = res.getByTestId('sec-dist')
  await expect(dist).toBeVisible()
  await expect(dist).toContainText(/Null distribution/i)
  await expect(dist).toContainText(/p-value\s+0?\.\d{3}|p-value\s+1\.000/)
  await expectPlots(dist)
})

test('split mode shows the "least trustworthy" warning', async ({ page }) => {
  const b = await backtestSetup(page, { strategy: 'sma_cross', mode: 'split' })
  // The warning is on the form as soon as the mode is chosen...
  await expect(b.getByTestId('split-warning')).toContainText(/least trustworthy/i)
  await b.getByRole('button', { name: 'Run backtest' }).click()
  // ...and again on the result.
  await expect(b.getByTestId('split-result-warning')).toContainText(/least trustworthy/i, { timeout: 60_000 })
})

test('a bad strategy param shows the 422 detail', async ({ page, consoleErrors }) => {
  const b = await backtestSetup(page, { strategy: 'sma_cross', mode: 'event' })
  const strat = b.getByTestId('strategy-params')
  await strat.getByLabel('fast', { exact: true }).fill('300')
  await strat.getByLabel('slow', { exact: true }).fill('200')
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/backtest') && r.request().method() === 'POST' && r.status() === 422),
    b.getByRole('button', { name: 'Run backtest' }).click(),
  ])
  const detail = (await resp.json()).detail as string
  expect(detail).toBe('fast must be < slow')
  const err = b.getByRole('alert').filter({ hasText: 'Backtest failed' })
  await expect(err).toBeVisible()
  await expect(err).toContainText(detail)
  // The browser logs every 4xx fetch as a console error; this one is the expected 422 under test.
  for (let i = consoleErrors.length - 1; i >= 0; i--) if (/status of 422/.test(consoleErrors[i])) consoleErrors.splice(i, 1)
})

test('a long background run can be cancelled and shows "Cancelled"', async ({ page }) => {
  test.slow()
  // walk_forward is used because it checks for cancellation between folds. In event mode the backend acknowledges
  // POST /runs/{id}/cancel but never stops (known backend bug, reported), so no "Cancelled" can appear there.
  // mc_signal refitting every bar with 2000 simulated paths on 20+ years of SPY is estimated at ~100 s,
  // far above the 20 s sync threshold, so the API runs it in the background.
  const b = await backtestSetup(page, { strategy: 'mc_signal', mode: 'walk_forward', start: '2000-01-01' })
  const strat = b.getByTestId('strategy-params')
  await strat.getByLabel('n_paths', { exact: true }).fill('2000')
  await strat.getByLabel('refit_every', { exact: true }).fill('1')
  await strat.getByLabel('closed_form', { exact: true }).setChecked(false)

  const est = page.waitForResponse((r) => r.url().includes('/api/backtest/estimate') && r.request().method() === 'POST')
  await b.getByRole('button', { name: 'Run backtest' }).click()
  const estimate = await (await est).json()
  test.skip(estimate.est_seconds <= 20, `estimate ${estimate.est_seconds}s keeps this run synchronous`)

  const cancel = b.getByRole('button', { name: 'Cancel' })
  await expect(cancel).toBeVisible({ timeout: 30_000 })
  await cancel.click()
  await expect(b.getByTestId('cancelled')).toHaveText('Cancelled', { timeout: 60_000 })
  await expect(b.getByRole('alert').filter({ hasText: 'Backtest failed' })).toHaveCount(0)
  await expect(view(page, 'backtest').getByTestId('bt-results')).toHaveCount(0)
})
