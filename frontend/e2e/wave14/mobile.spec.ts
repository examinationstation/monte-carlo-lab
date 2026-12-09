import { test, expect, sim, openSim, openAndRun, runKeys, expectResult, FAST } from './_helpers'

test.use({ viewport: { width: 390, height: 844 } })

test.describe('mobile 390 px', () => {
  test('Inputs and Results switch, sticky summary, taller chart, horizontal and non overlapping x ticks', async ({ page }) => {
    await openSim(page, FAST)
    const sw = sim(page).getByTestId('mobile-switch')
    await expect(sw).toBeVisible()
    await expect(sim(page).getByTestId('sim-inputs')).toBeVisible()
    await expect(sw.getByRole('radio', { name: 'Inputs' })).toBeChecked()
    await expect(sim(page).getByTestId('result-summary')).toHaveCount(0)

    await runKeys(page)
    await expectResult(page)
    // The first run moves to the results; the choice is then left alone.
    await expect(sw.getByRole('radio', { name: 'Results' })).toBeChecked()
    await expect(sim(page).getByTestId('sim-inputs')).toBeHidden()
    // The summary only shows on the Inputs tab (Wave 14e): the results tab has the verdict and chart instead.
    await expect(sim(page).getByTestId('result-summary')).toHaveCount(0)
    await sw.getByRole('radio', { name: 'Inputs' }).click()
    const summary = sim(page).getByTestId('result-summary')
    await expect(summary).toBeVisible()
    await expect(summary).toContainText('Median end price')
    await expect(summary).toContainText('Chance of a gain')

    // Sticky: still in view after scrolling the page.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await expect(summary).toBeInViewport()
    await page.evaluate(() => window.scrollTo(0, 0))
    await expect(summary).toBeInViewport()
    await summary.getByRole('button').click()
    await expect(sw.getByRole('radio', { name: 'Results' })).toBeChecked()

    // Chart is at least 300 px tall.
    const chart = sim(page).getByTestId('sim-chart').getByRole('group', { name: /Simulation chart/ })
    await chart.scrollIntoViewIfNeeded()
    await page.waitForTimeout(900)
    expect((await chart.boundingBox())!.height).toBeGreaterThanOrEqual(300)

    // x tick labels: horizontal and not overlapping (bounding boxes).
    const ticks = await chart.evaluate((el) =>
      [...el.querySelectorAll('.xtick text')].map((t) => {
        const r = (t as SVGTextElement).getBoundingClientRect()
        const tr = getComputedStyle(t as Element).transform
        return { l: r.left, r: r.right, w: r.width, h: r.height, rotated: !!(t as Element).getAttribute('transform')?.includes('rotate') || /rotate/.test(tr) }
      }),
    )
    expect(ticks.length).toBeGreaterThan(1)
    const ordered = [...ticks].sort((a, b) => a.l - b.l)
    for (const t of ordered) {
      expect(t.rotated).toBe(false)
      expect(t.w).toBeGreaterThan(t.h) // text wider than tall: not turned on its side
    }
    for (let i = 1; i < ordered.length; i++) expect(ordered[i].l, `tick ${i} overlaps the previous one`).toBeGreaterThanOrEqual(ordered[i - 1].r - 0.5)

    // Back to the inputs and to the results again.
    await sw.getByRole('radio', { name: 'Inputs' }).click()
    await expect(sim(page).getByTestId('sim-inputs')).toBeVisible()
    await sw.getByRole('radio', { name: 'Results' }).click()
    await expect(sim(page).getByTestId('sim-inputs')).toBeHidden()
  })

  test('pressing the summary shows the results', async ({ page }) => {
    await openAndRun(page)
    await sim(page).getByTestId('mobile-switch').getByRole('radio', { name: 'Inputs' }).click()
    await sim(page).getByTestId('result-summary').getByRole('button', { name: 'Show results' }).click()
    await expect(sim(page).getByTestId('sim-chart')).toBeVisible()
  })

  test('every top bar control is at least 44 px', async ({ page }) => {
    await openSim(page, FAST)
    const small = await page.getByTestId('top-bar').evaluate((bar) =>
      [...bar.querySelectorAll('a, button, input, [role="button"], [role="link"]')]
        .map((el) => {
          const r = (el as HTMLElement).getBoundingClientRect()
          const cs = getComputedStyle(el as HTMLElement)
          return { name: (el.getAttribute('aria-label') || (el as HTMLElement).innerText || el.tagName).slice(0, 30), w: r.width, h: r.height, vis: r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' }
        })
        .filter((c) => c.vis && (c.w < 43.5 || c.h < 43.5)),
    )
    expect(small).toEqual([])
  })

  test('the header has one merged "Search symbol" field and no welcome-link icon (desktop; the field is hidden under 640 px by design)', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await openSim(page, FAST)
    const bar = page.getByTestId('top-bar')
    await expect(bar.getByRole('combobox', { name: 'Search symbol' })).toBeVisible()
    await expect(bar.getByLabel('Search symbol')).toHaveCount(1)
    await expect(bar.getByRole('link', { name: /welcome|intro/i })).toHaveCount(0)
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(bar.getByRole('combobox', { name: 'Search symbol' })).toBeHidden()
  })
})
