import { test, expect, sim, openAndRun, chartBox, viewToggle, runKeys, rectOf } from './_helpers'
import type { Page } from '@playwright/test'
import fs from 'node:fs'

// A shared dev stack (Vite HMR reloads and a single backend worker used by other builders) can interrupt a run: retry.
test.describe.configure({ retries: 2 })

async function hoverChart(page: Page, fx = 0.6, fy = 0.5) {
  const b = await rectOf(chartBox(page))
  await page.mouse.move(b.x + b.width * fx, b.y + b.height * fy)
  return b
}

test.describe('chart interactions', () => {
  test('hover shows the tooltip with the day, date and percentile rows', async ({ page }) => {
    await openAndRun(page)
    await page.waitForTimeout(900) // draw in
    await hoverChart(page)
    const tip = sim(page).getByTestId('chart-tooltip')
    await expect(tip).toBeVisible()
    await expect(tip).toContainText('Day ')
    await expect(tip).toContainText(/95th percentile.*median.*5th percentile/)
    await expect(sim(page).getByTestId('chart-crosshair')).toBeVisible()
    await page.mouse.move(5, 5)
    await expect(tip).toBeHidden()
  })

  test('path highlight follows the pointer in the Paths view', async ({ page }) => {
    await openAndRun(page)
    await viewToggle(page).getByRole('radio', { name: 'Paths', exact: true }).click()
    await page.waitForTimeout(1200)
    const b = await rectOf(chartBox(page))
    // Scan down a column until a path is close enough to highlight.
    let found = false
    for (let i = 1; i < 20 && !found; i++) {
      await page.mouse.move(b.x + b.width * 0.7, b.y + (b.height * i) / 20)
      found = (await sim(page).getByTestId('path-highlight').count()) > 0
    }
    expect(found, 'a path-highlight polyline appears while hovering a path').toBe(true)
    await expect(sim(page).getByTestId('chart-tooltip')).toContainText(/About the \d+(st|nd|rd|th) percentile/)
  })

  test('drag zoom, Reset zoom button, double click and keyboard 0 reset', async ({ page }) => {
    await openAndRun(page)
    await page.waitForTimeout(900)
    const b = await rectOf(chartBox(page))
    const zoomAndCheck = async () => {
      await page.mouse.move(b.x + b.width * 0.3, b.y + b.height * 0.5)
      await page.mouse.down()
      await page.mouse.move(b.x + b.width * 0.45, b.y + b.height * 0.5, { steps: 4 })
      await expect(sim(page).getByTestId('zoom-rect')).toBeVisible()
      await page.mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.5, { steps: 4 })
      await page.mouse.up()
      await expect(sim(page).getByTestId('reset-zoom')).toBeVisible()
      await expect(sim(page).getByTestId('zoom-announce')).not.toHaveText('')
      await expect(chartBox(page)).toHaveAttribute('data-zoomed', 'true')
    }
    await zoomAndCheck()
    await sim(page).getByTestId('reset-zoom').click()
    await expect(sim(page).getByTestId('reset-zoom')).toHaveCount(0)

    await zoomAndCheck()
    await page.mouse.dblclick(b.x + b.width * 0.5, b.y + b.height * 0.5)
    await expect(sim(page).getByTestId('reset-zoom')).toHaveCount(0)

    await zoomAndCheck()
    await chartBox(page).focus()
    await page.keyboard.press('0')
    await expect(sim(page).getByTestId('reset-zoom')).toHaveCount(0)
    await expect(chartBox(page)).not.toHaveAttribute('data-zoomed', 'true')
  })
})

test.describe('histogram selection', () => {
  test('click selects a bar, highlights paths, shows selection-status; Escape clears; a new run clears', async ({ page }) => {
    await openAndRun(page)
    await viewToggle(page).getByRole('radio', { name: 'Histogram', exact: true }).click()
    const hist = sim(page).getByTestId('outcome-histogram-main')
    await expect(hist).toBeVisible()
    await page.waitForTimeout(900)
    const b = await rectOf(hist)
    await expect(sim(page).getByTestId('selection-status')).toHaveCount(0)
    // Click across the plot until a bar takes the selection (the mode bar is near the middle).
    for (const fx of [0.5, 0.45, 0.55, 0.4, 0.6]) {
      await page.mouse.click(b.x + b.width * fx, b.y + b.height * 0.8)
      if ((await sim(page).getByTestId('selection-status').count()) > 0) break
    }
    const status = sim(page).getByTestId('selection-status')
    await expect(status).toBeVisible()
    await expect(status).toContainText(/\d[\d,]* of \d[\d,]* shown paths end between \$/)
    await hist.focus()
    await page.keyboard.press('Escape')
    await expect(status).toHaveCount(0)

    await hist.focus()
    await page.keyboard.press('Enter')
    await expect(status).toBeVisible()
    await page.locator('body').click({ position: { x: 5, y: 300 } }) // blur the histogram: see the test.fail below
    await runKeys(page)
    await expect(sim(page).getByTestId('selection-status')).toHaveCount(0)
  })

  // APP BUG: Ctrl+Enter is documented as "run from anywhere", but with the histogram focused its Enter handler
  // (OutcomeHistogram onKeyDown) selects a bar instead and the run never starts.
  test.fail('Ctrl+Enter runs while the histogram has focus', async ({ page, posts }) => {
    await openAndRun(page)
    await viewToggle(page).getByRole('radio', { name: 'Histogram', exact: true }).click()
    await sim(page).getByTestId('outcome-histogram-main').focus()
    await page.keyboard.press('Control+Enter')
    await expect.poll(() => posts.length, { timeout: 5000 }).toBe(2)
  })

  test('the compact histogram in the outcome panel selects too', async ({ page }) => {
    await openAndRun(page)
    const compact = sim(page).getByTestId('outcome-histogram-compact').or(sim(page).getByTestId('outcome-histogram')).first()
    await compact.scrollIntoViewIfNeeded()
    await compact.focus()
    await page.keyboard.press('Enter')
    await expect(sim(page).getByTestId('selection-status')).toBeVisible()
  })
})

test.describe('compare', () => {
  test('save, toggle overlay, remove; a different seed with the same S0 stays unscaled', async ({ page }) => {
    await openAndRun(page)
    const bar = sim(page).getByTestId('compare-bar')
    await expect(bar.getByRole('button', { name: 'Save scenario' })).toBeEnabled()
    await expect(sim(page).getByTestId('compare-toggle')).toBeDisabled().catch(async () => {
      await expect(bar.getByRole('switch', { name: 'Compare' })).toBeDisabled()
    })
    await bar.getByRole('button', { name: 'Save scenario' }).click()
    const list = bar.getByRole('list', { name: 'Saved scenarios' })
    await expect(list.getByRole('listitem')).toHaveCount(1)
    const tgl = bar.getByRole('switch', { name: 'Compare' })
    await expect(tgl).toBeEnabled()
    await tgl.click()
    await expect(tgl).toBeChecked()

    // New seed: same symbol and S0, so the overlay must not be labelled as scaled and no compare-note appears.
    const seed = page.locator('#cb-seed')
    if (!(await seed.isVisible())) await sim(page).getByRole('button', { name: /Advanced/ }).click()
    await seed.fill('99')
    await runKeys(page)
    await expect(sim(page).getByTestId('verdict')).toBeVisible()
    await expect(sim(page).getByTestId('compare-note')).toHaveCount(0)
    await expect(sim(page)).not.toContainText(/scaled/i)

    await bar.getByRole('button', { name: /^Remove / }).click()
    await expect(list.getByRole('listitem')).toHaveCount(0)
    await expect(tgl).toBeDisabled()
  })
})

test.describe('export', () => {
  test('CSV download has dates and quantile columns', async ({ page }) => {
    await openAndRun(page)
    await sim(page).getByRole('button', { name: 'Export' }).click()
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Table as CSV' }).click()])
    expect(dl.suggestedFilename()).toMatch(/\.csv$/)
    const text = fs.readFileSync((await dl.path())!, 'utf8')
    const lines = text.trim().split(/\r?\n/)
    const h = lines.indexOf('date,p05,p25,p50,p75,p95')
    expect(h, 'quantile header row').toBeGreaterThan(0)
    expect(lines.length - h - 1).toBe(127)
    expect(lines[h + 1]).toMatch(/^\d{4}-\d{2}-\d{2},[\d.]+,[\d.]+,[\d.]+,[\d.]+,[\d.]+$/)
    expect(text).not.toMatch(/NaN|Infinity/)
  })

  test('PNG download starts', async ({ page }) => {
    await openAndRun(page)
    await page.waitForTimeout(900)
    await sim(page).getByRole('button', { name: 'Export' }).click()
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), page.getByRole('menuitem', { name: 'Chart as PNG' }).click()])
    expect(dl.suggestedFilename()).toMatch(/\.png$/)
  })
})
