import { test, expect, sim, openSim, openAndRun, runKeys, expectResult, expectNoBadNumbers, openAdvanced, viewToggle, traceTypes, FAST } from './_helpers'

// A shared dev stack (Vite HMR reloads and a single backend worker used by other builders) can interrupt a run: retry.
test.describe.configure({ retries: 2 })

const nth = (s: string) => Number(s.replace(/[^0-9.\-]/g, ''))

test.describe('run choreography', () => {
  test('first run shows the skeleton, then the chart, final stat text and a verdict matching the stats', async ({ page, posts }) => {
    await openSim(page, FAST)
    // Delay the answer so the skeleton is observable.
    await page.route(/\/api\/simulate(\?|$)/, async (route) => {
      await new Promise((r) => setTimeout(r, 900))
      await route.continue()
    })
    await page.keyboard.press('Control+Enter')
    await expect(sim(page).getByTestId('sim-skeleton-label')).toBeVisible()
    await expect(sim(page).getByTestId('sim-skeleton-label')).toHaveText('Simulating 2,000 paths')
    await expectResult(page)
    await expect(sim(page).getByTestId('sim-skeleton')).toHaveCount(0)
    await expect(sim(page).locator('[data-testid="sim-chart"] .js-plotly-plot, [data-testid="sim-chart"] svg').first()).toBeVisible()
    expect(posts).toHaveLength(1)

    const verdict = await sim(page).getByTestId('verdict').innerText()
    const cards = await sim(page).getByTestId('stat-card').allInnerTexts()
    const chance = cards.find((c) => c.startsWith('Chance of a gain'))!
    const pUpCard = Math.round(nth(chance.split('\n')[1]))
    expect(verdict).toContain(`In ${pUpCard} of 100`)
    const median = cards.find((c) => c.startsWith('Median end price'))!.split('\n')[1]
    expect(verdict).toContain(`Median end price ${median}`)
    await expectNoBadNumbers(page)
  })

  test('stat cards are stable once settled (count up has finished)', async ({ page }) => {
    await openAndRun(page)
    const a = await sim(page).getByTestId('stat-card').allInnerTexts()
    await page.waitForTimeout(1200)
    const b = await sim(page).getByTestId('stat-card').allInnerTexts()
    expect(b).toEqual(a)
  })
})

test.describe('presets', () => {
  test('are disabled before a fit, with the reason in the preset line', async ({ page }) => {
    await openSim(page, FAST)
    const row = sim(page).getByTestId('preset-row')
    await expect(row.getByRole('radio', { name: 'Aggressive' })).toBeDisabled()
    await expect(sim(page).getByTestId('preset-line')).toHaveText('Run once to fit the model')
  })

  test('apply changes drift and volatility, send exactly one POST; Balanced clears overrides', async ({ page, posts }) => {
    await openAndRun(page, 's=SPY&src=sample&n=2000&seed=7')
    expect(posts).toHaveLength(1)
    expect(posts[0].engine_params ?? {}).toEqual({})
    const row = sim(page).getByTestId('preset-row')
    await expect(sim(page).getByTestId('preset-line')).toHaveText('The fitted drift and volatility')
    const driftField = sim(page).getByTestId('slider-drift').getByRole('spinbutton')
    const volField = sim(page).getByTestId('slider-vol').getByRole('spinbutton')
    const d0 = Number(await driftField.inputValue())
    const v0 = Number(await volField.inputValue())

    const before = posts.length
    const respP = page.waitForResponse((r) => /\/api\/simulate(\?|$)/.test(r.url()) && r.request().method() === 'POST')
    await row.getByRole('radio', { name: 'Conservative' }).click()
    await respP
    await expect(sim(page).getByTestId('preset-line')).toHaveText('Half the fitted drift, a quarter more volatility')
    await page.waitForTimeout(1200) // auto update debounce must not send a second request
    expect(posts.length).toBe(before + 1)
    const ep = posts[posts.length - 1].engine_params
    expect(ep.mu).toBeLessThan(ep.sigma) // daily units: tiny numbers, not annual percent
    expect(Number(await driftField.inputValue())).toBeCloseTo(d0 / 2, 0)
    expect(Number(await volField.inputValue())).toBeCloseTo(v0 * 1.25, 0)

    const respA = page.waitForResponse((r) => /\/api\/simulate(\?|$)/.test(r.url()) && r.request().method() === 'POST')
    await row.getByRole('radio', { name: 'Aggressive' }).click()
    await respA
    expect(posts[posts.length - 1].engine_params.mu).toBeGreaterThan(ep.mu)

    const respB = page.waitForResponse((r) => /\/api\/simulate(\?|$)/.test(r.url()) && r.request().method() === 'POST')
    await row.getByRole('radio', { name: 'Balanced' }).click()
    await respB
    expect(posts[posts.length - 1].engine_params ?? {}).toEqual({})
    await expect(sim(page).getByTestId('preset-line')).toHaveText('The fitted drift and volatility')
  })
})

test.describe('Advanced disclosure', () => {
  test('holds engine, seed, dates, source, variance reduction, target and stop; drift and volatility stay visible', async ({ page }) => {
    await openSim(page, FAST)
    await expect(sim(page).getByTestId('slider-drift')).toBeVisible()
    await expect(sim(page).getByTestId('slider-vol')).toBeVisible()
    const toggle = sim(page).getByRole('button', { name: /Advanced/ })
    // Non default seed in the URL opens the block by itself; close it to check the hidden state.
    if ((await toggle.getAttribute('aria-expanded')) === 'true') await toggle.click()
    await expect(sim(page).locator('#cb-engine')).toBeHidden()
    await expect(sim(page).locator('#cb-seed')).toBeHidden()
    await openAdvanced(sim(page))
    for (const id of ['#cb-engine', '#cb-seed', '#cb-start', '#cb-end', '#cb-source', '#cb-target', '#cb-stop']) {
      await expect(sim(page).locator(id)).toBeVisible()
    }
    await expect(sim(page).getByRole('switch', { name: 'Antithetic' }).or(sim(page).getByLabel('Antithetic')).first()).toBeVisible()
  })
})

test.describe('verdict and view toggle', () => {
  test('toggle switches Fan, Paths, Histogram; the verdict stays', async ({ page }) => {
    await openAndRun(page)
    const v = await sim(page).getByTestId('verdict').innerText()
    const group = viewToggle(page)
    await group.getByRole('radio', { name: 'Paths', exact: true }).click()
    await expect.poll(async () => (await traceTypes(page)).includes('scattergl'), { timeout: 20_000 }).toBe(true)
    await group.getByRole('radio', { name: 'Histogram', exact: true }).click()
    await expect(sim(page).getByTestId('outcome-histogram-main')).toBeVisible()
    await group.getByRole('radio', { name: 'Fan', exact: true }).click()
    await expect(sim(page).getByTestId('sim-chart')).toBeVisible()
    expect(await sim(page).getByTestId('verdict').innerText()).toBe(v)
  })
})

test.describe('shortcuts', () => {
  test('Ctrl+Enter in a field runs exactly once', async ({ page, posts }) => {
    await openAndRun(page)
    const n = posts.length
    const seed = sim(page).locator('#cb-seed')
    await openAdvanced(sim(page))
    await seed.focus()
    await runKeys(page)
    await page.waitForTimeout(800)
    expect(posts.length).toBe(n + 1)
  })

  test('R runs, V cycles fan, paths, histogram, Shift+R resets inputs, ? opens help', async ({ page, posts }) => {
    await openAndRun(page)
    await page.locator('body').click({ position: { x: 5, y: 300 } })
    const n = posts.length
    const resp = page.waitForResponse((r) => /\/api\/simulate(\?|$)/.test(r.url()) && r.request().method() === 'POST')
    await page.keyboard.press('r')
    await resp
    await page.waitForTimeout(600)
    expect(posts.length).toBe(n + 1)

    const g = viewToggle(page)
    await expect(g.getByRole('radio', { name: 'Fan', exact: true })).toBeChecked()
    await page.keyboard.press('v')
    await expect(g.getByRole('radio', { name: 'Paths', exact: true })).toBeChecked()
    await page.keyboard.press('v')
    await expect(g.getByRole('radio', { name: 'Histogram', exact: true })).toBeChecked()
    await page.keyboard.press('v')
    await expect(g.getByRole('radio', { name: 'Fan', exact: true })).toBeChecked()

    await page.keyboard.press('Shift+R')
    await expect(sim(page).getByTestId('slider-horizon-field')).toHaveValue('252')
    await expect(sim(page).getByTestId('slider-paths-field')).toHaveValue('10000')

    await page.keyboard.press('?')
    const dlg = page.getByRole('dialog')
    await expect(dlg).toBeVisible()
    for (const t of ['Run the simulation', 'Reset the inputs', 'Switch the chart view']) await expect(dlg).toContainText(t)
    await page.keyboard.press('Escape')
    await expect(dlg).toHaveCount(0)
  })
})
