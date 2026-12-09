import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { test, expect, sim, openSim, openAndRun, runKeys, expectResult, viewToggle, rectOf } from './_helpers'

// Wave 14 performance spec. Frame times come from requestAnimationFrame deltas, long tasks from a PerformanceObserver.
// Headless Edge on the machine noted in the report: numbers are indicative, not a benchmark. Hard assertion: no task over
// 1000 ms (a frozen tab). The 60 fps target is recorded honestly as met or not met in docs/verify/wave14-perf.md.

const REPORT = path.resolve('..', 'docs', 'verify', 'wave14-perf.md')
const FROZEN_MS = 1000
const P50_TARGET = 17.5 // ms: one 60 Hz frame plus slack
const P95_TARGET = 25 // ms

interface Stat { name: string; frames: number; p50: number; p95: number; max: number; longTasks: number; longest: number; fps: number }
const results: Stat[] = []
const extra: string[] = []

async function install(page: Page) {
  await page.addInitScript(() => {
    const w = window as any
    w.__rec = { frames: [] as number[], tasks: [] as number[], on: false, last: 0 }
    try {
      new PerformanceObserver((l) => { if (w.__rec.on) for (const e of l.getEntries()) w.__rec.tasks.push(e.duration) }).observe({ entryTypes: ['longtask'] })
    } catch { /* longtask unsupported */ }
    const tick = (t: number) => {
      if (w.__rec.on) {
        if (w.__rec.last) w.__rec.frames.push(t - w.__rec.last)
        w.__rec.last = t
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
}
const start = (page: Page) => page.evaluate(() => { const r = (window as any).__rec; r.frames = []; r.tasks = []; r.last = 0; r.on = true })
async function stop(page: Page, name: string): Promise<Stat> {
  await page.waitForTimeout(150) // let a trailing long task report
  const r = await page.evaluate(() => { const r = (window as any).__rec; r.on = false; return { frames: r.frames as number[], tasks: r.tasks as number[] } })
  const f = [...r.frames].sort((a, b) => a - b)
  const q = (p: number) => (f.length ? f[Math.min(f.length - 1, Math.floor(p * (f.length - 1) + 0.5))] : NaN)
  const total = f.reduce((a, b) => a + b, 0)
  const s: Stat = {
    name, frames: f.length, p50: q(0.5), p95: q(0.95), max: f[f.length - 1] ?? NaN,
    longTasks: r.tasks.length, longest: r.tasks.length ? Math.max(...r.tasks) : 0, fps: total > 0 ? (f.length / total) * 1000 : NaN,
  }
  results.push(s)
  expect(s.longest, `${name}: longest task ${s.longest.toFixed(0)} ms (frozen tab)`).toBeLessThan(FROZEN_MS)
  expect(s.frames, `${name}: frames were recorded`).toBeGreaterThan(10)
  return s
}

test.describe.configure({ mode: 'serial' })
test.setTimeout(240_000)

test('(a) paths draw in at 10,000 paths', async ({ page }) => {
  await install(page)
  await openSim(page, 's=SPY&src=sample&n=10000&h=252&seed=7&v=paths')
  await expect(sim(page).getByRole('button', { name: 'Run', exact: true })).toBeEnabled()
  await runKeys(page) // warm up: chunks, plotly, WebGL context
  await expectResult(page)
  await page.waitForTimeout(1500)
  await start(page)
  await runKeys(page)
  await expectResult(page)
  await page.waitForTimeout(2500) // the draw in and the count up
  await stop(page, '(a) draw in, 10,000 x 252, Paths view')
})

test('(b) slider drag with live re-run', async ({ page }) => {
  await install(page)
  await openAndRun(page, 's=SPY&src=sample&n=10000&h=252&seed=7')
  await page.waitForTimeout(1500)
  const range = sim(page).getByTestId('slider-drift-range')
  // The drift slider stays disabled until the fit for the asset has loaded (a separate request); a drag before then does nothing.
  await expect(range).toBeEnabled({ timeout: 30_000 })
  const b = await rectOf(range)
  const y = b.y + b.height / 2
  const x0 = b.x + b.width * 0.5
  let live = 0
  page.on('request', (r) => { if (r.method() === 'POST' && /\/api\/simulate(\?|$)/.test(r.url())) live++ })
  await start(page)
  await page.mouse.move(x0, y)
  await page.mouse.down()
  for (let i = 0; i < 60; i++) {
    const t = i / 59
    await page.mouse.move(x0 + b.width * 0.3 * Math.sin(t * Math.PI * 2), y)
    await page.waitForTimeout(30) // about 2 s of drag
  }
  await page.mouse.up()
  await page.waitForTimeout(1500)
  await stop(page, '(b) drift slider drag, live update on, 10,000 x 252')
  // The scenario only measures something if the live re-run fired during the drag.
  expect(live, 'live re-runs during the drag').toBeGreaterThan(1)
  extra.push(`Slider drag sent ${live} simulate request(s) (Wave 14e throttles the live re-run while dragging, so several requests per drag are expected; the last one is the commit).`)
  await expectResult(page)
})

test('(c) view switch Fan, Paths, Histogram', async ({ page }) => {
  await install(page)
  await openAndRun(page, 's=SPY&src=sample&n=10000&h=252&seed=7')
  await page.waitForTimeout(1500)
  const g = viewToggle(page)
  await rectOf(g)
  await start(page)
  for (let round = 0; round < 3; round++) {
    for (const v of ['Paths', 'Histogram', 'Fan']) {
      await g.getByRole('radio', { name: v, exact: true }).click()
      await page.waitForTimeout(700)
    }
  }
  await stop(page, '(c) view switch Fan, Paths, Histogram x3, 10,000 x 252')
})

test('(d) largest Paths view the UI allows: 100,000 x 500, long tasks after the response', async ({ page }) => {
  await install(page)
  await page.addInitScript(() => {
    const w = window as any
    const orig = window.fetch.bind(window)
    window.fetch = async (...a: Parameters<typeof fetch>) => {
      const res = await orig(...a)
      const url = typeof a[0] === 'string' ? a[0] : a[0] instanceof Request ? a[0].url : String(a[0])
      const m = (a[1]?.method ?? (a[0] instanceof Request ? a[0].method : 'GET')).toUpperCase()
      if ((m === 'POST' && /\/api\/simulate(\?|$)/.test(url)) || (m === 'GET' && /\/api\/runs\/[^/?]+(\?|$)/.test(url))) {
        w.__tResp = performance.now()
        w.__rec.frames = []; w.__rec.tasks = []; w.__rec.last = 0; w.__rec.on = true
      }
      return res
    }
  })
  await openSim(page, 's=SPY&src=sample&n=100000&h=500&seed=7&v=paths')
  await expect(sim(page).getByRole('button', { name: 'Run', exact: true })).toBeEnabled()
  await page.keyboard.press('Control+Enter')
  await expect(sim(page).getByTestId('verdict')).toBeVisible({ timeout: 200_000 })
  const t0 = await page.evaluate(() => (window as any).__tResp as number)
  await expect.poll(async () => (await page.evaluate(() => {
    const el = document.querySelector('[data-testid="sim-chart"] .js-plotly-plot') as any
    return !!el && Array.isArray(el.data) && el.data.some((t: any) => t.type === 'scattergl') && el.querySelectorAll('canvas').length > 0
  })), { timeout: 30_000 }).toBe(true)
  const tDrawn = await page.evaluate(() => performance.now())
  await page.waitForTimeout(2500)
  const s = await stop(page, '(d) after the response, 100,000 x 500, Paths view')
  extra.push(`Paths drawn ${(tDrawn - t0).toFixed(0)} ms after the response arrived (100,000 x 500; 100,000 x 2520 is over the 5e7 cell cap and the UI refuses it).`)
  expect(s.longest).toBeLessThan(FROZEN_MS)
})

test.afterAll(({}, info) => {
  const cpus = os.cpus()
  const base = String(info.project.use.baseURL ?? '')
  const server = base.includes(':5173') ? 'Vite dev server (React development mode, not a production build)' : `production build served by vite preview at ${base}`
  const rows = results.map((s) => {
    const ok = s.p50 <= P50_TARGET && s.p95 <= P95_TARGET
    return `| ${s.name} | ${s.frames} | ${s.p50.toFixed(1)} | ${s.p95.toFixed(1)} | ${s.max.toFixed(1)} | ${s.fps.toFixed(0)} | ${s.longTasks} | ${s.longest.toFixed(0)} | ${ok ? 'met' : 'NOT met'} |`
  })
  const md = [
    '# Wave 14 performance',
    '',
    `Measured ${new Date().toISOString()} by \`frontend/e2e/wave14/perf.spec.ts\` in headless Microsoft Edge (Playwright, channel msedge), ${server}, backend on :8000.`,
    `Machine: ${cpus[0]?.model.trim() ?? 'unknown CPU'}, ${cpus.length} logical cores, ${(os.totalmem() / 2 ** 30).toFixed(0)} GB RAM, ${os.platform()} ${os.release()}. Headless, software or default GPU, no vsync guarantee: treat as indicative.`,
    '',
    `Method: requestAnimationFrame deltas are the frame times; long tasks come from a PerformanceObserver (tasks over 50 ms). The hard assertion is that no task exceeds ${FROZEN_MS} ms (no frozen tab). The 60 fps target is judged as p50 <= ${P50_TARGET} ms and p95 <= ${P95_TARGET} ms.`,
    '',
    '| Scenario | Frames | p50 ms | p95 ms | Worst frame ms | Mean fps | Long tasks | Longest task ms | 60 fps target |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---|',
    ...rows,
    '',
    ...extra.map((e) => `- ${e}`),
    '',
    `Reading the numbers: p50 and p95 are computed from requestAnimationFrame deltas; the idle rAF rate here is about ${Math.min(...results.map((s) => s.p50)).toFixed(1)} ms per frame. Across the four scenarios the worst single frame is ${Math.max(...results.map((s) => s.max)).toFixed(0)} ms and the longest task is ${Math.max(...results.map((s) => s.longest)).toFixed(0)} ms (limit for a frozen tab: ${FROZEN_MS} ms). Scenarios meeting the p50 and p95 target: ${results.filter((s) => s.p50 <= P50_TARGET && s.p95 <= P95_TARGET).length} of ${results.length}. Single main thread blocks (Plotly redraws, WebGL upload of the path cloud, the response parse) show as hitches in the worst frame and longest task columns even where the percentiles pass. A real 60 Hz display and the production build are expected to differ.`,
    '',
  ].join('\n')
  fs.mkdirSync(path.dirname(REPORT), { recursive: true })
  fs.writeFileSync(REPORT, md)
})
