import { test, expect, sim, openSim, openAndRun, runKeys, expectResult, expectNoBadNumbers, openAdvanced, viewToggle, traceTypes, FAST } from './_helpers'

// A shared dev stack (Vite HMR reloads and a single backend worker used by other builders) can interrupt a run: retry.
test.describe.configure({ retries: 2 })

const field = (page: import('@playwright/test').Page, id: string) => sim(page).getByTestId(id).getByRole('spinbutton')
const noSubFloor = (posts: Record<string, any>[]) => expect(posts.filter((p) => p.n_paths < 1000)).toEqual([])

test.describe('path count edges', () => {
  test('0 and 1 paths never reach the server: the field holds the UI floor of 1000', async ({ page, posts }) => {
    await openAndRun(page)
    const paths = field(page, 'slider-paths')
    for (const v of ['0', '1', '-5', '999']) {
      await paths.fill(v)
      await paths.press('Enter')
      await expect(paths).toHaveValue('1000')
    }
    await page.waitForTimeout(1200)
    noSubFloor(posts)
  })

  test('an empty paths field shows a validation error and keeps the last valid value', async ({ page, posts }) => {
    await openAndRun(page)
    const n = posts.length
    const paths = field(page, 'slider-paths')
    await paths.fill('')
    await paths.press('Enter')
    await expect(sim(page).getByTestId('slider-paths')).toContainText('Enter a number.')
    await page.keyboard.press('Control+Enter')
    await page.waitForTimeout(1000)
    noSubFloor(posts)
    expect(posts.length).toBeLessThanOrEqual(n + 1)
  })

  test('0 and 1 paths in the URL are rejected with a notice and the default stays', async ({ page, posts }) => {
    for (const n of ['0', '1', '999']) {
      await openSim(page, `src=sample&n=${n}`)
      await expect(sim(page).getByTestId('url-rejected')).toContainText('number of paths')
      await expect(sim(page).getByTestId('slider-paths-field')).toHaveValue('10000')
    }
    expect(posts).toHaveLength(0)
  })

  test('20000 paths: chart draws in every view, the tab stays responsive', async ({ page }) => {
    await openAndRun(page, 's=SPY&src=sample&n=20000&h=252&seed=7')
    await expect(sim(page).getByTestId('meta-line')).toContainText('20,000 paths')
    await expect.poll(async () => (await traceTypes(page)).length, { timeout: 20_000 }).toBeGreaterThan(0)
    // A frozen main thread would not answer this within the budget.
    const t0 = Date.now()
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(0))))
    expect(Date.now() - t0).toBeLessThan(2000)
    await viewToggle(page).getByRole('radio', { name: 'Paths', exact: true }).click()
    await expect.poll(async () => (await traceTypes(page)).includes('scattergl'), { timeout: 20_000 }).toBe(true)
    await viewToggle(page).getByRole('radio', { name: 'Histogram', exact: true }).click()
    await expect(sim(page).getByTestId('outcome-histogram-main')).toBeVisible()
    await expectNoBadNumbers(page)
  })
})

test.describe('size limit', () => {
  test('100,000 paths x 2520 days is over the cell cap: stale chip or size hint, Run is disabled, nothing is sent', async ({ page, posts }) => {
    await openSim(page, 's=SPY&src=sample&n=100000&h=2520&seed=7')
    await expect(sim(page).getByTestId('size-hint')).toContainText('over the limit')
    await expect(sim(page).getByRole('button', { name: 'Run', exact: true })).toBeDisabled()
    await page.keyboard.press('Control+Enter')
    await page.waitForTimeout(1000)
    expect(posts).toHaveLength(0)
  })
})

test.describe('zero volatility', () => {
  test('sigma 0 completes: bands collapse, verdict is sensible, no NaN text anywhere', async ({ page, posts }) => {
    await openAndRun(page)
    const vol = field(page, 'slider-vol')
    await vol.fill('0')
    await vol.press('Enter')
    await expect.poll(() => posts.length, { timeout: 15_000 }).toBeGreaterThan(1)
    expect(posts[posts.length - 1].engine_params.sigma).toBe(0)
    await expect(sim(page).getByTestId('verdict')).toContainText('More than 99 in 100', { timeout: 15_000 })
    const verdict = await sim(page).getByTestId('verdict').innerText()
    const prices = [...verdict.matchAll(/\$([\d,]+\.\d\d)/g)].map((m) => m[1])
    expect(prices).toHaveLength(3) // median, p05, p95
    expect(new Set(prices).size).toBe(1) // equal bands: the fan has collapsed to one line
    await expectNoBadNumbers(page)
    for (const v of ['Paths', 'Histogram', 'Fan']) {
      await viewToggle(page).getByRole('radio', { name: v, exact: true }).click()
      await page.waitForTimeout(500)
      await expectNoBadNumbers(page)
    }
    await viewToggle(page).getByRole('radio', { name: 'Histogram', exact: true }).click()
    await expect(sim(page).getByTestId('outcome-histogram-main')).toBeVisible()
  })

  test('volatility 0 sent from a link-less run via Advanced-free path: Reset to fitted brings it back', async ({ page, posts }) => {
    await openAndRun(page)
    const vol = field(page, 'slider-vol')
    const fitted = await vol.inputValue()
    await vol.fill('0')
    await vol.press('Enter')
    await expect.poll(() => posts.length, { timeout: 15_000 }).toBeGreaterThan(1)
    await sim(page).getByRole('button', { name: 'Reset to fitted' }).click()
    await expect.poll(() => posts[posts.length - 1].engine_params ?? {}, { timeout: 15_000 }).toEqual({})
    await expect(vol).toHaveValue(fitted)
  })
})

test.describe('invalid input', () => {
  test('horizon: letters, negative and empty are never sent', async ({ page, posts }) => {
    await openAndRun(page)
    const n0 = posts.length
    const h = field(page, 'slider-horizon')
    await h.fill('-5')
    await h.press('Enter')
    await expect(h).toHaveValue('1') // clamped to the field minimum, not negative
    await h.fill('')
    await h.press('Enter')
    await expect(sim(page).getByTestId('slider-horizon')).toContainText('Enter a number.')
    await h.fill('99999')
    await h.press('Enter')
    await expect(h).toHaveValue('2520')
    await page.waitForTimeout(1200)
    for (const p of posts.slice(n0)) {
      expect(p.horizon_days).toBeGreaterThanOrEqual(1)
      expect(p.horizon_days).toBeLessThanOrEqual(2520)
    }
    await expectNoBadNumbers(page)
  })

  test('seed, target and stop: negative, letters and empty never produce a bad request', async ({ page, posts }) => {
    await openAndRun(page)
    await openAdvanced(sim(page))
    const n0 = posts.length
    const seed = sim(page).locator('#cb-seed')
    const target = sim(page).locator('#cb-target')
    const stop = sim(page).locator('#cb-stop')
    for (const loc of [seed, target, stop]) {
      for (const v of ['-5', 'abc', '']) {
        await loc.fill(v).catch(() => undefined)
        await loc.press('Enter').catch(() => undefined)
      }
    }
    await page.waitForTimeout(1500)
    for (const p of posts.slice(n0)) {
      if (p.seed !== undefined) expect(p.seed).toBeGreaterThanOrEqual(0)
      for (const k of ['target', 'stop']) if (p[k] != null) expect(p[k]).toBeGreaterThan(0)
    }
    await expectNoBadNumbers(page)
    await expect(sim(page).getByRole('button', { name: 'Run', exact: true })).toBeVisible()
  })

  test('drift and volatility fields: out of range values are clamped, text is rejected', async ({ page }) => {
    await openAndRun(page)
    const vol = field(page, 'slider-vol')
    const max = await sim(page).getByTestId('slider-vol-range').getAttribute('max')
    expect(Number(max)).toBeGreaterThan(0)
    await vol.fill('-30')
    await vol.press('Enter')
    await expect(vol).toHaveValue('0')
    await vol.fill('1e9')
    await vol.press('Enter')
    expect(Number(await vol.inputValue())).toBeLessThanOrEqual(Number(max) + 1e-9)
    await expectNoBadNumbers(page)
  })

  test('a symbol that does not exist gives a readable error, then the page recovers', async ({ page, allowConsole }) => {
    // The failed request is deliberate: the browser logs the 404 itself (not an app message).
    allowConsole.push(/Failed to load resource: the server responded with a status of (404|422|400)/)
    await openSim(page, 's=ZZZZZZZZ9&src=yfinance')
    await expect(sim(page).getByRole('button', { name: 'Run', exact: true })).toBeEnabled()
    await page.keyboard.press('Control+Enter')
    const panel = page.getByRole('alert').filter({ hasText: 'Simulation failed' })
    await expect(panel).toBeVisible({ timeout: 30_000 })
    await expectNoBadNumbers(page)
    await expect(panel).not.toContainText(/Traceback|\{"detail"/)
  })
})
