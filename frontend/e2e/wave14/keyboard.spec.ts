import { test, expect, sim, openSim, openAndRun, expectResult, chartBox, viewToggle, runKeys, FAST } from './_helpers'

// A shared dev stack (Vite HMR reloads and a single backend worker used by other builders) can interrupt a run: retry.
test.describe.configure({ retries: 2 })

test('keyboard only: run, toggle view, select a histogram bar, zoom and reset', async ({ page, posts }) => {
  await openSim(page, FAST)
  await page.locator('body').click({ position: { x: 3, y: 400 } })
  // Run with R (focus is on the page body, not in a field).
  const resp = page.waitForResponse((r) => /\/api\/simulate(\?|$)/.test(r.url()) && r.request().method() === 'POST')
  await page.keyboard.press('r')
  await resp
  await expectResult(page)
  expect(posts).toHaveLength(1)

  // Chart: focus, zoom in with +, reset with 0.
  await chartBox(page).focus()
  await page.keyboard.press('ArrowRight')
  await expect(sim(page).getByTestId('chart-readout')).not.toBeEmpty()
  await page.keyboard.press('+')
  await expect(sim(page).getByTestId('reset-zoom')).toBeVisible()
  await expect(sim(page).getByTestId('zoom-announce')).not.toHaveText('')
  await page.keyboard.press('0')
  await expect(sim(page).getByTestId('reset-zoom')).toHaveCount(0)

  // View toggle with V, to the histogram.
  await page.locator('body').click({ position: { x: 3, y: 400 } })
  await page.keyboard.press('v')
  await page.keyboard.press('v')
  await expect(viewToggle(page).getByRole('radio', { name: 'Histogram', exact: true })).toBeChecked()

  // Histogram bar: focus, arrows, Enter selects, Escape clears.
  const hist = sim(page).getByTestId('outcome-histogram-main')
  await hist.focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  const status = sim(page).getByTestId('selection-status')
  await expect(status).toBeVisible()
  await expect(status).toContainText('shown paths end between')
  await page.keyboard.press('Escape')
  await expect(status).toHaveCount(0)
})

test('the view toggle works with arrow keys', async ({ page }) => {
  await openAndRun(page)
  await viewToggle(page).getByRole('radio', { name: 'Fan', exact: true }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(viewToggle(page).getByRole('radio', { name: 'Paths', exact: true })).toBeChecked()
})
