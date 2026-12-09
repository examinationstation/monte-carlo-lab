import { test, expect, backendReady } from './screens/_helpers'
import { expectNoBadNumbers } from './wave14/_helpers'

// Wave 14e dashboard (#/home): every panel is built from real responses (health, data, simulate, runs, engines, models, strategies).

const num = (s: string) => Number(s.replace(/[^0-9.\-]/g, ''))
const dash = (page: import('@playwright/test').Page) => page.locator('[data-view="home"]')

async function openDash(page: import('@playwright/test').Page, opts: { reduced?: boolean } = {}) {
  await backendReady(page)
  await page.emulateMedia({ reducedMotion: opts.reduced ? 'reduce' : 'no-preference' })
  await page.goto('/#/home')
  await expect(dash(page)).toBeVisible()
}

async function settled(page: import('@playwright/test').Page) {
  const d = dash(page)
  await expect(d.getByTestId('hero-caption')).toBeVisible({ timeout: 90_000 })
  await expect(d.getByTestId('m-last')).toContainText(/\d/, { timeout: 30_000 })
  await expect(d.getByTestId('v-now')).toContainText(/\d/, { timeout: 30_000 })
}

test.describe('dashboard', () => {
  test('every panel renders from real responses with non empty, finite values', async ({ page }) => {
    await openDash(page)
    await settled(page)
    const d = dash(page)
    for (const id of ['dash-headline', 'dash-metrics', 'dash-hero', 'dash-watchlist', 'dash-featured', 'dash-explore', 'dash-distribution', 'dash-telemetry']) {
      await expect(d.getByTestId(id), id).toBeVisible()
    }
    await expect(d.getByRole('heading', { level: 1 })).toContainText('SPY')
    await expect(d.getByTestId('hero-verdict')).toContainText(/SPY.*after 1 year.*Median end price/)
    await expect(d.getByRole('link', { name: 'Run simulation' })).toBeVisible()
    await expect(d.getByTestId('tour-link')).toBeVisible()
    await expect(d.getByTestId('count-engines')).toHaveText(/^\d+$/)
    await expect(d.getByTestId('count-models')).toHaveText(/^\d+$/)
    expect(num(await d.getByTestId('count-engines').innerText())).toBeGreaterThan(0)

    // Count ups settle: wait for the metric values to stop changing, then check each is a finite number.
    await expect.poll(async () => (await d.getByTestId('m-last').innerText()).trim(), { timeout: 10_000 }).toMatch(/^\$?[\d,]+\.\d+$|^[\d,]+(\.\d+)?$/)
    const last = num(await d.getByTestId('m-last').innerText())
    expect(Number.isFinite(last) && last > 0).toBe(true)
    for (const id of ['m-vol', 'm-dd', 'v-now', 'v-avg', 'v-peak']) {
      const t = (await d.getByTestId(id).innerText()).trim()
      expect(t, id).toMatch(/\d/)
      expect(Number.isFinite(num(t)), `${id} = ${t}`).toBe(true)
    }
    expect(num(await d.getByTestId('v-peak').innerText())).toBeGreaterThanOrEqual(num(await d.getByTestId('v-avg').innerText()) - 0.05)
    await expect(d.getByTestId('vol-spark')).toBeVisible()
    await expect(d.getByTestId('dash-histogram')).toBeVisible()
    await expect(d.getByTestId('hero-caption')).toContainText(/10,000 paths, 252 days/)
    // The hero fan and the histogram drew a real plotly chart.
    await expect.poll(() => d.locator('.js-plotly-plot').evaluateAll((els) => els.filter((e: any) => Array.isArray(e.data) && e.data.length > 0).length)).toBeGreaterThanOrEqual(2)

    await expect(d.getByTestId('watch-row')).toHaveCount(5)
    for (const row of await d.getByTestId('watch-row').all()) {
      await expect(row).not.toContainText('No data')
      expect(num((await row.innerText()).split('\n').find((l) => /\d/.test(l) && !/^1y/.test(l)) ?? 'x')).not.toBeNaN()
    }
    await expect(d.getByTestId('explore-row')).toHaveCount(5)
    const counts = await d.getByTestId('explore-count').allInnerTexts()
    for (const c of counts.slice(0, 4)) expect(c, 'explore count').toMatch(/^\d[\d,]*\+?$/)
    await expect(d.getByTestId('latest-run').or(d.getByText('No runs yet.'))).toBeVisible()
    await expectNoBadNumbers(page)
  })

  test('clicking a watch row switches the hero symbol', async ({ page }) => {
    await openDash(page)
    await settled(page)
    const d = dash(page)
    await expect(d.getByRole('heading', { level: 1 })).toContainText('SPY')
    const row = d.getByRole('button', { name: 'Show QQQ' }).and(d.getByTestId('watch-row'))
    await row.click()
    await expect(row).toHaveAttribute('aria-pressed', 'true')
    await expect(d.getByRole('heading', { level: 1 })).toContainText('QQQ')
    await expect(d.getByTestId('hero-caption')).toContainText('QQQ', { timeout: 90_000 })
    await expect(d.getByTestId('dash-metrics')).toContainText('QQQ at a glance')
    await expect(d.getByTestId('dash-distribution')).toContainText('QQQ paths', { timeout: 30_000 })
    // The hero dots do the same.
    await d.getByTestId('dash-hero').getByRole('button', { name: 'Show GLD' }).click()
    await expect(d.getByRole('heading', { level: 1 })).toContainText('GLD')
    await expect(d.getByTestId('hero-caption')).toContainText('GLD', { timeout: 90_000 })
  })

  test('Look ahead re-simulates the hero over 3 months, 1 year or 3 years with a matching verdict', async ({ page }) => {
    await openDash(page)
    await settled(page)
    const d = dash(page)
    const group = d.getByRole('radiogroup', { name: 'Look ahead' })
    await expect(group.getByRole('radio', { name: '1 year' })).toBeChecked()
    await expect(d.getByTestId('hero-verdict')).toContainText(/after 1 year/)
    await expect(d.getByRole('link', { name: 'Run simulation' })).toHaveAttribute('href', '#/simulate?s=SPY&h=252&run=1')
    const bodies: number[] = []
    page.on('request', (r) => {
      if (r.method() === 'POST' && /\/api\/simulate(\?|$)/.test(r.url())) { try { bodies.push(r.postDataJSON().horizon_days) } catch { /* ignore */ } }
    })
    await group.getByRole('radio', { name: '3 years' }).click()
    await expect(d.getByTestId('hero-verdict')).toContainText(/after 3 years/, { timeout: 90_000 })
    await expect(d.getByTestId('hero-caption')).toContainText('756 days', { timeout: 90_000 })
    await expect(d.getByTestId('hero-verdict')).toContainText(/In \d+ of 100|Fewer than 1 in 100|More than 99 in 100/)
    await expect(d.getByRole('link', { name: 'Run simulation' })).toHaveAttribute('href', '#/simulate?s=SPY&h=756&run=1')
    expect(bodies).toContain(756)
    await group.getByRole('radio', { name: '3 months' }).click()
    await expect(d.getByTestId('hero-verdict')).toContainText(/after 63 trading days/, { timeout: 90_000 })
    await expect(d.getByTestId('hero-caption')).toContainText('63 days', { timeout: 90_000 })
    await expectNoBadNumbers(page)
  })

  test('one failed endpoint shows an error in its own panels only', async ({ page, allowConsole }) => {
    allowConsole.push(/ERR_FAILED|Failed to load resource/i) // the aborted request is logged by the browser on purpose
    await page.route(/\/api\/data\?symbol=SPY(&|$)/, (r) => r.abort())
    await openDash(page)
    const d = dash(page)
    await expect(d.getByTestId('dash-metrics').getByText('Could not load SPY')).toBeVisible({ timeout: 30_000 })
    await expect(d.getByTestId('dash-telemetry').getByText('Could not load SPY')).toBeVisible()
    await expect(d.getByTestId('watch-row').first()).toContainText('No data')
    // Everything else still loads: the hero simulation, the other assets, the counts.
    await expect(d.getByTestId('hero-caption')).toBeVisible({ timeout: 90_000 })
    await expect(d.getByTestId('dash-hero').getByText('Could not simulate SPY')).toHaveCount(0)
    await expect(d.getByTestId('watch-row').nth(1)).not.toContainText('No data')
    await expect(d.getByTestId('count-engines')).toHaveText(/^\d+$/)
    await expect(d.getByTestId('dash-explore')).toBeVisible()
    await expect(d.getByRole('link', { name: 'Run simulation' })).toBeVisible()
  })

  test('a failed hero simulation shows an error in the hero and the distribution only', async ({ page, allowConsole }) => {
    allowConsole.push(/ERR_FAILED|Failed to load resource/i)
    await page.route(/\/api\/simulate(\?|$)/, (r) => r.abort())
    await openDash(page)
    const d = dash(page)
    await expect(d.getByTestId('dash-hero').getByText('Could not simulate SPY')).toBeVisible({ timeout: 60_000 })
    await expect(d.getByTestId('dash-distribution').getByText('No distribution yet')).toBeVisible()
    await expect(d.getByTestId('hero-verdict')).not.toContainText(/Median end price/)
    await expect(d.getByTestId('m-last')).toContainText(/\d/, { timeout: 30_000 })
    await expect(d.getByTestId('v-now')).toContainText(/\d/)
  })

  test('390 px: no horizontal overflow and the panels stack', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openDash(page)
    await settled(page)
    const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, bw: document.body.scrollWidth }))
    expect(o.sw).toBeLessThanOrEqual(o.cw)
    expect(o.bw).toBeLessThanOrEqual(o.cw)
    const d = dash(page)
    // Under 768 px the lab status moves out of the headline into its own panel, once (test ids stay unique).
    await expect(d.getByTestId('dash-lab-status')).toBeVisible()
    await expect(d.getByTestId('dash-headline').getByTestId('dash-status')).toHaveCount(0)
    await expect(d.getByTestId('dash-lab-status').getByTestId('dash-status')).toHaveCount(1)
    await expect(d.getByTestId('count-engines')).toHaveCount(1)
    await expect(d.getByTestId('count-engines')).toHaveText(/^\d+$/)
    await expect(d.getByTestId('count-models')).toHaveCount(1)
    const tops = await dash(page).locator('section[data-testid^="dash-"]').evaluateAll((els) => els.map((e) => ({ l: e.getBoundingClientRect().left, r: e.getBoundingClientRect().right })))
    for (const t of tops) {
      expect(t.l).toBeGreaterThanOrEqual(-0.5)
      expect(t.r).toBeLessThanOrEqual(390.5)
    }
  })

  test('reduced motion: values are final at once and nothing transforms in flight', async ({ page }) => {
    await openDash(page, { reduced: true })
    await settled(page)
    const d = dash(page)
    const a = await d.getByTestId('dash-triplet').innerText()
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(0)))))
    expect(await d.getByTestId('dash-triplet').innerText()).toBe(a)
    expect(a).not.toMatch(/^\s*\$?0(\.0+)?\s*$/m)
    const running = await page.evaluate(() =>
      document.getAnimations().filter((an) => {
        const kf = (an.effect as KeyframeEffect | null)?.getKeyframes?.() ?? []
        return an.playState === 'running' && kf.some((k) => 'transform' in k || 'translate' in k || 'scale' in k || 'rotate' in k)
      }).length,
    )
    expect(running).toBe(0)
  })

  test('the primary action opens the simulator and runs once', async ({ page }) => {
    await openDash(page)
    await dash(page).getByRole('link', { name: 'Run simulation' }).click()
    await expect(page).toHaveURL(/#\/simulate/)
    await expect(page.locator('[data-view="simulate"]')).toBeVisible()
    await expect(page.locator('[data-view="simulate"]').getByTestId('verdict')).toBeVisible({ timeout: 90_000 })
  })
})
