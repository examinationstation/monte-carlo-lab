import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { clickRun, expect, openAdvanced, openView, runBtn, setField, test, view } from './screens/_helpers'

// Wave 13 performance budget: time from the simulation response to the first paint of the Paths view (scattergl on screen)
// must be under 1.5 s. 100,000 paths at horizon 2520 is 2.52e8 cells, above the 5e7 cap (MAX_CELLS) the form and the API
// enforce, so the UI refuses it; the cases measured are the largest runs the UI allows. Numbers go to docs/verify/wave13-perf.md.

const BUDGET_MS = 1500
const REPORT = path.resolve('..', 'docs', 'verify', 'wave13-perf.md')

interface Case {
  name: string
  paths: number
  horizon: number
}
const CASES: Case[] = [
  { name: 'sync, 100,000 paths x 50 days (5.0e6 cells, the largest synchronous run)', paths: 100_000, horizon: 50 },
  { name: 'background, 100,000 paths x 500 days (5.0e7 cells, the largest run the UI allows at 100,000 paths)', paths: 100_000, horizon: 500 },
  { name: 'background, 19,800 paths x 2520 days (4.99e7 cells, the largest run the UI allows at horizon 2520; the paths slider keeps 3 significant figures)', paths: 19_800, horizon: 2520 },
]

/** Records performance.now() when the last simulation response arrives and when the Paths chart first paints after it. */
async function instrument(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, number | undefined | unknown>
    const orig = window.fetch.bind(window)
    window.fetch = async (...args: Parameters<typeof fetch>) => {
      const res = await orig(...args)
      const url = typeof args[0] === 'string' ? args[0] : args[0] instanceof Request ? args[0].url : String(args[0])
      const method = (args[1]?.method ?? (args[0] instanceof Request ? args[0].method : 'GET')).toUpperCase()
      // The result arrives as POST /api/simulate (sync) or GET /api/runs/<id> (background job result).
      if ((method === 'POST' && /\/api\/simulate(\?|$)/.test(url)) || (method === 'GET' && /\/api\/runs\/[^/?]+(\?|$)/.test(url))) {
        w.__tResp = performance.now()
        const el = document.querySelector('[data-testid="sim-chart"] .js-plotly-plot') as (HTMLElement & { data?: unknown }) | null
        w.__dataAtResp = el?.data ?? null
        w.__tPaint = undefined
      }
      return res
    }
    const tick = () => {
      if (w.__tResp != null && w.__tPaint === undefined) {
        const el = document.querySelector('[data-testid="sim-chart"] [data-mode="paths"] .js-plotly-plot') as (HTMLElement & { data?: { type?: string }[] }) | null
        if (el && el.data && el.data !== w.__dataAtResp && el.data.some((t) => t.type === 'scattergl') && el.querySelectorAll('canvas').length > 0) {
          // First frame after the draw call returned.
          requestAnimationFrame(() => requestAnimationFrame(() => { w.__tPaint = performance.now() }))
          w.__tPaint = -1
        }
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
}

const times = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __tResp?: number; __tPaint?: number }
  return { resp: w.__tResp ?? null, paint: w.__tPaint ?? null }
})

test('first paint of the Paths view after the response is under 1.5 s at the largest runs the UI allows', async ({ page }) => {
  test.setTimeout(420_000)
  await instrument(page)
  await openView(page, 'simulate')
  const s = view(page, 'simulate')
  await openAdvanced(s)
  await s.locator('#cb-start').fill('2016-01-01')
  await s.locator('#cb-end').fill('2026-01-01')

  // The form refuses 100,000 x 2520 outright: record what it says.
  await setField(s, 'Number of paths', 100_000)
  await setField(s, 'Horizon', 2520)
  const refused = await runBtn(page).isDisabled()
  const refusal = (await s.locator('aside').innerText()).match(/[^.\n]*(exceeds|too (large|big)|at most|cap)[^.\n]*/i)?.[0]?.trim() ?? ''

  // A small run first, then Paths view (the toggle only shows with a result); the view mode persists across runs.
  await setField(s, 'Number of paths', 1000)
  await setField(s, 'Horizon', 252)
  await clickRun(page)
  await expect(s.getByTestId('stat-card')).toHaveCount(4, { timeout: 60_000 })
  await s.getByRole('radio', { name: 'Paths', exact: true }).click()
  await expect(s.locator('[data-mode="paths"]')).toBeVisible()
  await s.getByRole('switch', { name: 'Auto update' }).uncheck()

  const rows: { c: Case; ms: number; runMs: number }[] = []
  for (const c of CASES) {
    await setField(s, 'Number of paths', c.paths)
    await setField(s, 'Horizon', c.horizon)
    await page.evaluate(() => { const w = window as unknown as { __tResp?: number; __tPaint?: number }; w.__tResp = undefined; w.__tPaint = undefined })
    const t0 = Date.now()
    await clickRun(page)
    await expect.poll(async () => (await times(page)).resp, { timeout: 300_000 }).not.toBeNull()
    const runMs = Date.now() - t0
    await expect(s.getByTestId('meta-line')).toContainText(`${c.paths.toLocaleString('en-US')} paths`, { timeout: 30_000 })
    await expect.poll(async () => (await times(page)).paint, { timeout: 30_000 }).toBeGreaterThan(0)
    const t = await times(page)
    const ms = t.paint! - t.resp!
    console.log(`[perf] ${c.name}: response to first paint ${ms.toFixed(0)} ms (click to done ${runMs} ms)`)
    rows.push({ c, ms, runMs })
  }

  const worst = Math.max(...rows.map((r) => r.ms))
  const cpu = os.cpus()[0]
  const lines = [
    '# Wave 13 performance: simulation response to first paint of the Paths view',
    '',
    `Budget: ${BUDGET_MS} ms. Measured by \`frontend/e2e/perf.spec.ts\` (headless Microsoft Edge via Playwright, SPY, GBM, 2016-2026 history, Paths view, seed default).`,
    `Method: a fetch wrapper records performance.now() when the result response arrives (POST /api/simulate for a synchronous run, GET /api/runs/<id> for a background job); a rAF loop records the second animation frame after the Paths chart has a new scattergl trace with a canvas. The span includes JSON parse, React render, Plotly draw and the first frame.`,
    `Machine: ${cpu?.model ?? 'unknown CPU'} x ${os.cpus().length}, ${(os.totalmem() / 2 ** 30).toFixed(1)} GiB RAM, ${os.platform()} ${os.release()}, Node ${process.version}. Date ${new Date().toISOString().slice(0, 10)}.`,
    '',
    `Requested case: 100,000 paths x horizon 2520 = 2.52e8 cells. The simulate form and the API cap a request at 5.0e7 cells (path count x days x assets), so this exact run cannot be made${refused ? ': the Run button is disabled' : ''}${refusal ? ` (the form says: "${refusal}")` : ''}. The cases below are the largest runs the UI allows.`,
    '',
    '| Case | Response to first paint (ms) | Click to result shown (ms) | Within budget |',
    '| --- | ---: | ---: | --- |',
    ...rows.map((r) => `| ${r.c.name} | ${r.ms.toFixed(0)} | ${r.runMs} | ${r.ms <= BUDGET_MS ? 'yes' : 'NO'} |`),
    '',
    `Worst case: ${worst.toFixed(0)} ms (${worst <= BUDGET_MS ? 'within' : 'OVER'} the ${BUDGET_MS} ms budget). The paint time does not depend on the path count (the response carries a fixed sample of display paths and the quantile bands) but grows with the horizon (points per path).`,
    '',
  ]
  fs.writeFileSync(REPORT, lines.join('\n'), 'utf8')
  expect(refused || refusal !== '', '100,000 x 2520 is refused by the UI').toBe(true)
  for (const r of rows) expect(r.ms, `${r.c.name}: response to first paint`).toBeLessThanOrEqual(BUDGET_MS)
})
