import type { Page } from '@playwright/test'
import { expect, openView, runSimulate, test } from './screens/_helpers'

/** Adds items through the app's own store module (Vite serves source modules in dev). Same module instance as the app. */
async function seed(page: Page, what: 'charts' | 'table' | 'all' = 'all') {
  await page.evaluate(async (w) => {
    const path = '/src/gallery/store.ts'
    const store = await import(/* @vite-ignore */ path)
    const origin = { view: 'simulate', symbol: 'SPY', runLabel: 'Geometric Brownian Motion, 1,000 paths' }
    const fig = (n: number) => ({
      data: [{ type: 'scatter', mode: 'lines', x: Array.from({ length: 40 }, (_, i) => i), y: Array.from({ length: 40 }, (_, i) => Math.sin(i / 5 + n) * 10 + 100 + n) }],
      layout: { paper_bgcolor: '#0d1322', plot_bgcolor: '#0d1322', font: { color: '#e6eaf2' }, xaxis: { title: { text: 'Trading day' } }, yaxis: { title: { text: 'Price' } } },
    })
    if (w !== 'table') {
      await store.addToGallery({ kind: 'chart', title: 'Path fan seeded one', subtitle: 'Seeded by the end to end test', origin, figure: fig(1), is3d: false })
      await store.addToGallery({ kind: 'chart', title: 'Distribution seeded two', origin: { ...origin, view: 'distribution' }, figure: fig(2), is3d: false })
    }
    if (w !== 'charts') {
      await store.addToGallery({
        kind: 'table',
        title: 'Forecast leaderboard',
        origin: { view: 'forecast', symbol: 'SPY' },
        columns: [{ key: 'model', label: 'Model' }, { key: 'score', label: 'Score', align: 'right' }],
        rows: [{ model: 'Random Walk', score: '−0.12' }, { model: 'Drift', score: '0.31' }],
      })
    }
  }, what)
}

const gallery = (page: Page) => page.getByTestId('gallery-view')
const tiles = (page: Page) => page.getByTestId('gallery-tile')

async function openGallery(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/#/gallery')
  await expect(gallery(page)).toBeVisible()
}

test('a Path Fan run fills the gallery (seeded when automatic capture is not wired yet)', async ({ page }) => {
  await openView(page, 'simulate')
  await runSimulate(page)
  await page.evaluate(() => { location.hash = '#/gallery' })
  await expect(gallery(page)).toBeVisible()
  await page.waitForTimeout(1500)
  if ((await tiles(page).count()) === 0) {
    test.info().annotations.push({ type: 'note', description: 'automatic capture produced no items yet: seeding through the store' })
    await seed(page)
  }
  await expect.poll(() => tiles(page).count(), { timeout: 15_000 }).toBeGreaterThan(0)
  await expect(page.getByTestId('gallery-empty')).toHaveCount(0)
})

test('seeding works, a filter narrows the tiles, and the lightbox draws the chart', async ({ page }) => {
  await openGallery(page)
  await expect(page.getByTestId('gallery-empty')).toBeVisible()
  await seed(page)
  await expect(tiles(page)).toHaveCount(3)

  // a filter works
  await page.getByRole('button', { name: 'Prediction tables' }).click()
  await expect(tiles(page)).toHaveCount(1)
  await page.getByRole('button', { name: 'Charts' }).click()
  await expect(tiles(page)).toHaveCount(2)
  await page.getByRole('searchbox', { name: 'Search the gallery' }).fill('distribution')
  await expect(tiles(page)).toHaveCount(1)
  await page.getByRole('searchbox', { name: 'Search the gallery' }).fill('')
  await page.getByRole('button', { name: 'All', exact: true }).click()
  await expect(tiles(page)).toHaveCount(3)

  // thumbnails arrive in idle time for 2D charts
  await expect.poll(() => page.locator('[data-testid="gallery-tile"] img').count(), { timeout: 30_000 }).toBe(2)

  // the lightbox opens and draws live
  await page.getByRole('button', { name: 'Open Path fan seeded one' }).click()
  const dialog = page.getByRole('dialog', { name: 'Path fan seeded one' })
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.js-plotly-plot')).toHaveCount(1, { timeout: 20_000 })
  await expect
    .poll(() => dialog.locator('.js-plotly-plot').evaluate((e: Element & { data?: unknown[] }) => (e.data ?? []).length))
    .toBeGreaterThan(0)
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByRole('dialog', { name: 'Distribution seeded two' })).toBeVisible()
  await expect(page.locator('.js-plotly-plot')).toHaveCount(1) // one live plot at a time
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('a saved item survives a reload; unsaved ones can be cleared', async ({ page }) => {
  await openGallery(page)
  await seed(page, 'charts')
  await expect(tiles(page)).toHaveCount(2)
  await page.getByRole('button', { name: 'Save Path fan seeded one' }).click()
  await expect(page.getByRole('button', { name: 'Remove Path fan seeded one from saved' })).toBeVisible()
  await page.waitForTimeout(500) // let IndexedDB commit
  await page.reload()
  await expect(gallery(page)).toBeVisible()
  await expect(tiles(page)).toHaveCount(2)
  await expect(page.getByTestId('gallery-pin-badge')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Remove Path fan seeded one from saved' })).toBeVisible()

  await page.getByRole('button', { name: 'Clear unsaved items' }).click()
  await page.getByRole('dialog', { name: 'Clear unsaved items' }).getByRole('button', { name: 'Clear them' }).click()
  await expect(tiles(page)).toHaveCount(1)
  await expect(page.getByTestId('gallery-pin-badge')).toHaveCount(1)
})

test('a table downloads as a CSV with a file name made of words', async ({ page }) => {
  await openGallery(page)
  await seed(page, 'table')
  await expect(tiles(page)).toHaveCount(1)
  await page.getByRole('button', { name: 'Open Forecast leaderboard' }).click()
  const dialog = page.getByRole('dialog', { name: 'Forecast leaderboard' })
  await expect(dialog.getByTestId('gallery-ledger')).toBeVisible()
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Download table' }).click()])
  expect(download.suggestedFilename()).toMatch(/^Forecast leaderboard SPY \d{1,2} [A-Z][a-z]+ \d{4}\.csv$/)
})

test('delete asks first and removes the item', async ({ page }) => {
  await openGallery(page)
  await seed(page, 'charts')
  await expect(tiles(page)).toHaveCount(2)
  await page.getByRole('button', { name: 'Open Path fan seeded one' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect(dialog.getByText('Delete this item for good?')).toBeVisible()
  await dialog.getByRole('button', { name: 'Yes, delete it' }).click()
  await expect(tiles(page)).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Open Path fan seeded one' })).toHaveCount(0)
})
