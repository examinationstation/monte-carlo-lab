import type { Page, Route } from '@playwright/test'
import { expect, setField, test } from './screens/_helpers' // shared fixture: console errors and warnings fail the test

/**
 * Section 9.3 edge cases in the UI: the API `detail` reaches the screen for a bad symbol, a
 * huge request and a dead backend. Failures are simulated with page.route; nothing is stopped.
 * (Plain @playwright/test on purpose: deliberate 4xx/5xx responses log "Failed to load resource"
 * console errors, which the shared consoleErrors fixture would flag. Uncaught page errors are
 * still asserted below.)
 */

const NOT_FOUND = 'unknown symbol ZZZZQ (tried yfinance, twelvedata): yfinance: no data returned for ZZZZQ'
const HUGE = 'n_paths * horizon_days * assets = 252,000,000 exceeds 50,000,000; reduce paths or horizon'
const DOWN = /Cannot reach the backend on port 8000/

test.beforeEach(async ({ page }) => {
  const errs: string[] = []
  page.on('pageerror', (e) => errs.push(e.message))
  ;(page as Page & { _pageErrors?: string[] })._pageErrors = errs
})
test.afterEach(async ({ page }) => {
  expect((page as Page & { _pageErrors?: string[] })._pageErrors ?? [], 'uncaught page errors').toEqual([])
})

/** Wait for the backend (through the Vite proxy) so a startup 502 isn't mistaken for the mock. */
async function backendReady(page: Page) {
  await expect
    .poll(async () => (await page.request.get('/api/health').catch(() => null))?.status() ?? 0, { timeout: 60_000 })
    .toBe(200)
}

const isPost = (route: Route, path: string) => {
  const u = new URL(route.request().url())
  return route.request().method() === 'POST' && u.pathname === path
}

async function openSimulate(page: Page) {
  await backendReady(page)
  await page.goto('/#/simulate')
  await expect(page.locator('[data-view="simulate"]')).toBeVisible()
  return page.locator('[data-view="simulate"]')
}

const run = (sim: ReturnType<Page['locator']>) => sim.getByRole('button', { name: 'Run', exact: true })
const failed = (sim: ReturnType<Page['locator']>) => sim.getByRole('alert').filter({ hasText: 'Simulation failed' })

// This spec fabricates failing responses (404, 422, 502, aborted requests) on purpose, and the browser itself logs each failed
// request as a console error ("Failed to load resource", "net::ERR_..."). Those lines are expected here and nowhere else.
test.beforeEach(async ({ allowConsole }) => {
  allowConsole.push(/Failed to load resource|net::ERR_|Failed to fetch|NetworkError/i)
})

test.describe('Simulate: bad symbol', () => {
  test('404 detail is shown verbatim', async ({ page }) => {
    const sim = await openSimulate(page)
    await page.route('**/api/simulate**', (route) =>
      isPost(route, '/api/simulate')
        ? route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ detail: NOT_FOUND }) })
        : route.continue(),
    )
    await sim.locator('#cb-symbol').fill('ZZZZQ')
    await run(sim).click()
    const err = failed(sim)
    await expect(err).toBeVisible({ timeout: 30_000 })
    await expect(err).toContainText('unknown symbol ZZZZQ')
    await expect(err).toContainText('tried yfinance, twelvedata')
    await expect(err).not.toContainText('Request failed (404)')
    await expect(sim.getByRole('button', { name: 'Retry' })).toBeVisible()
  })

  test('real backend: a malformed symbol gives the readable 422 detail', async ({ page }) => {
    const sim = await openSimulate(page)
    await sim.locator('#cb-symbol').fill('BAD SYMBOL')
    const [resp] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/simulate') && r.request().method() === 'POST', { timeout: 30_000 }),
      run(sim).click(),
    ]).catch(() => [null] as const)
    // The estimate call may fail first (422) and surface through the same error panel.
    const err = failed(sim)
    await expect(err).toBeVisible({ timeout: 30_000 })
    await expect(err).toContainText(/invalid symbol/i)
    await expect(err).toContainText(/SPY|BTC\/USD/)
    await expect(err).not.toContainText('[object Object]')
    await expect(err).not.toContainText(/Request failed \(\d+\)/)
    void resp
  })

  test('Backtest view shows the 404 detail too', async ({ page }) => {
    await backendReady(page)
    await page.route('**/api/backtest**', (route) =>
      isPost(route, '/api/backtest')
        ? route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ detail: NOT_FOUND }) })
        : route.continue(),
    )
    await page.goto('/#/backtest')
    const b = page.locator('[data-view="backtest"]')
    await expect(b.getByRole('button', { name: 'Run backtest' })).toBeVisible()
    await b.getByRole('button', { name: 'Run backtest' }).click()
    const err = b.getByTestId('error-state')
    await expect(err).toBeVisible({ timeout: 30_000 })
    await expect(err).toContainText('unknown symbol ZZZZQ')
  })
})

test.describe('Simulate: huge request', () => {
  test('the form blocks paths x horizon over the limit and explains why', async ({ page }) => {
    const sim = await openSimulate(page)
    let posted = 0
    page.on('request', (r) => {
      if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/simulate') posted++
    })
    await setField(sim, 'Horizon', 2520)
    await setField(sim, 'Number of paths', 100_000) // max paths x 2520 days >> 50M cells
    const hint = sim.getByTestId('size-hint')
    await expect(hint).toBeVisible()
    await expect(hint).toContainText('over the limit')
    await expect(hint).toContainText('Reduce the paths or the horizon')
    await expect(run(sim)).toBeDisabled()
    expect(posted).toBe(0)
  })

  test('a server-side 422 for a huge request is shown verbatim', async ({ page }) => {
    const sim = await openSimulate(page)
    await page.route('**/api/simulate**', (route) =>
      isPost(route, '/api/simulate')
        ? route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ detail: [{ loc: ['body'], msg: `Value error, ${HUGE}`, type: 'value_error' }] }) })
        : route.continue(),
    )
    await run(sim).click()
    const err = failed(sim)
    await expect(err).toBeVisible({ timeout: 30_000 })
    await expect(err).toContainText('exceeds 50,000,000')
    await expect(err).toContainText('reduce paths or horizon')
    await expect(err).not.toContainText('[object Object]')
  })

  test('a "use background=true" 422 string is shown verbatim', async ({ page }) => {
    const sim = await openSimulate(page)
    await page.route('**/api/simulate**', (route) =>
      isPost(route, '/api/simulate')
        ? route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ detail: 'estimated 99 s — use background=true' }) })
        : route.continue(),
    )
    await run(sim).click()
    await expect(failed(sim)).toContainText('estimated 99 s')
  })
})

test.describe('backend down', () => {
  test('Simulate: a 502 with no detail shows the start-the-backend message', async ({ page }) => {
    const sim = await openSimulate(page)
    await page.route('**/api/simulate**', (route) => route.fulfill({ status: 502, contentType: 'text/plain', body: 'Bad Gateway' }))
    await run(sim).click()
    const err = failed(sim)
    await expect(err).toBeVisible({ timeout: 30_000 })
    await expect(err).toContainText(DOWN)
    await expect(err).toContainText('scripts\\dev.ps1')
    await expect(err).not.toContainText('Request failed (502)')
    await expect(sim.getByRole('button', { name: 'Retry' })).toBeVisible()
  })

  test('Simulate: 503 and 504 map to the same message', async ({ page }) => {
    const sim = await openSimulate(page)
    for (const status of [503, 504]) {
      await page.unroute('**/api/simulate**').catch(() => {})
      await page.route('**/api/simulate**', (route) => route.fulfill({ status, body: '' }))
      await run(sim).click()
      await expect(failed(sim)).toContainText(DOWN, { timeout: 30_000 })
    }
  })

  test('Simulate: a refused connection (network error) shows the same message', async ({ page }) => {
    const sim = await openSimulate(page)
    await page.route('**/api/simulate**', (route) => route.abort('connectionrefused'))
    await run(sim).click()
    await expect(failed(sim)).toContainText(DOWN, { timeout: 30_000 })
  })

  test('Simulate: a 502 that carries an API detail keeps the detail', async ({ page }) => {
    const sim = await openSimulate(page)
    await page.route('**/api/simulate**', (route) =>
      isPost(route, '/api/simulate')
        ? route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ detail: 'upstream data sources unavailable' }) })
        : route.continue(),
    )
    await run(sim).click()
    const err = failed(sim)
    await expect(err).toContainText('upstream data sources unavailable', { timeout: 30_000 })
    await expect(err).not.toContainText(DOWN)
  })

  test('Simulate: recovers after the backend comes back (Retry works)', async ({ page }) => {
    const sim = await openSimulate(page)
    await page.route('**/api/simulate**', (route) => route.fulfill({ status: 502, body: '' }))
    await run(sim).click()
    await expect(failed(sim)).toContainText(DOWN, { timeout: 30_000 })
    await page.unroute('**/api/simulate**')
    await sim.getByRole('button', { name: 'Retry' }).click()
    await expect(sim.getByTestId('stat-card').first()).toBeVisible({ timeout: 60_000 })
    await expect(failed(sim)).toHaveCount(0)
  })

  test('Forecast: a dead backend is reported, not a blank screen', async ({ page }) => {
    await backendReady(page)
    await page.route('**/api/forecast**', (route) => route.fulfill({ status: 502, body: '' })) // run and estimate
    await page.goto('/#/forecast')
    const f = page.locator('[data-view="forecast"]')
    await expect(f.getByRole('button', { name: 'Run forecast' })).toBeVisible()
    await expect(f.getByRole('alert').filter({ hasText: DOWN }).first()).toBeVisible({ timeout: 30_000 })
  })

  test('Backtest: a 502 shows the start-the-backend message', async ({ page }) => {
    await backendReady(page)
    await page.route('**/api/backtest**', (route) =>
      isPost(route, '/api/backtest') ? route.fulfill({ status: 502, body: '' }) : route.continue(),
    )
    await page.goto('/#/backtest')
    const b = page.locator('[data-view="backtest"]')
    await expect(b.getByRole('button', { name: 'Run backtest' })).toBeVisible()
    await b.getByRole('button', { name: 'Run backtest' }).click()
    await expect(b.getByTestId('error-state')).toContainText(DOWN, { timeout: 30_000 })
  })

  test('Optimiser: a 502 shows the start-the-backend message', async ({ page }) => {
    await backendReady(page)
    await page.route('**/api/optimise**', (route) =>
      isPost(route, '/api/optimise') ? route.fulfill({ status: 502, body: '' }) : route.continue(),
    )
    await page.goto('/#/optimiser')
    const o = page.locator('[data-view="optimiser"]')
    await expect(o.getByRole('button', { name: 'Run optimiser' })).toBeVisible()
    await o.getByRole('button', { name: 'Run optimiser' }).click()
    await expect(o.getByRole('alert').filter({ hasText: DOWN }).first()).toBeVisible({ timeout: 30_000 })
  })
})
