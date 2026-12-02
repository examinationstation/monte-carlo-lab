/**
 * Records real API answers for the snapshot build (see src/snapshot/replay.ts).
 * Needs the backend on :8000 and the dev server on :5173. Run from frontend/:
 *   node scripts/record-snapshot.mjs && node scripts/prune-snapshot.mjs
 * It drives every view with its DEFAULT settings, stores each API answer as .snapshot/<hash>.json,
 * then fetches the detail of every stored run so the snapshot's polling and History both work.
 */
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from '@playwright/test'
import { snapshotHash, snapshotKey } from './snapshot-hash.mjs'

const OUT = path.resolve('.snapshot')
const APP = 'http://localhost:5173'

// Runs created from here on belong to this recording; prune-snapshot.mjs keeps only those.
const STARTED = new Date().toISOString()
const uiRuns = new Set()
fs.rmSync(OUT, { recursive: true, force: true })
fs.mkdirSync(OUT, { recursive: true })
let saved = 0
const save = (method, p, body, status, json) => {
  if (status >= 500) return // never record a server failure as the answer
  fs.writeFileSync(path.join(OUT, `${snapshotHash(snapshotKey(method, p, body))}.json`), JSON.stringify({ status, body: json }))
  saved++
}

const browser = await chromium.launch({ channel: 'msedge' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.on('response', async (res) => {
  const u = new URL(res.url())
  if (!u.pathname.startsWith('/api/')) return
  const req = res.request()
  try {
    const p = u.pathname.slice(4) + u.search
    const m = /^\/runs\/([^/?]+)$/.exec(u.pathname.slice(4))
    if (m) uiRuns.add(decodeURIComponent(m[1])) // a run the pages opened: prune-snapshot.mjs must keep it
    save(req.method(), p, req.postData(), res.status(), await res.json())
  } catch { /* non-JSON answers are not needed */ }
})
const view = (id) => page.locator(`[data-view="${id}"]`)
const go = async (id) => { await page.goto(`${APP}/#/${id}`); await page.waitForTimeout(2500) }
const step = async (label, fn) => {
  const t = Date.now()
  try { await fn(); console.log(`ok   ${label} (${Math.round((Date.now() - t) / 1000)} s)`) } catch (e) { console.log(`FAIL ${label}: ${String(e).split('\n')[0]}`) }
}
const idle = () => page.waitForLoadState('networkidle', { timeout: 600_000 }).catch(() => undefined)

await step('home', async () => { await go('home'); await page.waitForSelector('[data-view="home"] .js-plotly-plot', { timeout: 120_000 }); await idle() })
await step('simulate', async () => {
  await go('simulate')
  await view('simulate').getByRole('button', { name: 'Run', exact: true }).click()
  await view('simulate').getByTestId('meta-line').waitFor({ timeout: 300_000 }); await idle()
})
await step('distribution', async () => { await go('distribution'); await idle() })
await step('convergence', async () => {
  await go('convergence')
  const c = view('convergence')
  await c.getByRole('button', { name: 'Run comparison' }).click(); await idle(); await page.waitForTimeout(3000); await idle()
  await c.getByRole('button', { name: 'Run seed sweep' }).click(); await idle(); await page.waitForTimeout(3000); await idle()
})
await step('regime', async () => {
  await go('regime')
  await view('regime').getByRole('button', { name: /^Run Hidden Markov Regimes on/ }).first().click()
  await view('regime').getByTestId('regime-view').waitFor({ timeout: 300_000 }); await idle()
})
await step('simulate again (back to the default run)', async () => {
  await go('simulate')
  await view('simulate').getByRole('button', { name: 'Run', exact: true }).click(); await idle()
})
await step('compare', async () => {
  await go('compare')
  await view('compare').getByRole('button', { name: 'Run comparison' }).click()
  await view('compare').getByTestId('tail-row').first().waitFor({ timeout: 600_000 }); await idle()
  await view('compare').getByRole('button', { name: 'Run calibration' }).click().catch(() => undefined)
  await view('compare').getByTestId('calibration-card').waitFor({ timeout: 900_000 }).catch(() => undefined); await idle()
})
await step('forecast', async () => {
  await go('forecast')
  await view('forecast').getByRole('button', { name: 'Run forecast' }).click()
  await view('forecast').getByTestId('forecast-results').waitFor({ timeout: 1_200_000 }); await idle()
})
await step('backtest', async () => {
  await go('backtest')
  await view('backtest').getByRole('button', { name: 'Run backtest' }).click()
  await view('backtest').getByTestId('bt-results').waitFor({ timeout: 900_000 }); await idle()
})
await step('optimiser', async () => {
  await go('optimiser')
  await view('optimiser').getByRole('button', { name: 'Run optimiser' }).click()
  await view('optimiser').getByTestId('optimise-results').waitFor({ timeout: 900_000 }); await idle()
})
for (const id of ['history', 'console', 'gallery', 'home']) await step(id, async () => { await go(id); await idle() })

// Every stored run's detail and status, so History can open them and background jobs finish on replay.
await step('run details', async () => {
  const runs = await (await page.request.get(`${APP}/api/runs?limit=200`)).json()
  const list = Array.isArray(runs) ? runs : runs.items ?? runs.runs ?? []
  for (const r of list) {
    const id = r.run_id ?? r.id
    if (!id) continue
    const res = await page.request.get(`${APP}/api/runs/${encodeURIComponent(id)}`)
    if (res.ok()) save('GET', `/runs/${encodeURIComponent(id)}`, null, res.status(), await res.json())
  }
  fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify({ recorded: new Date().toISOString().slice(0, 10), started: STARTED, uiRuns: [...uiRuns], runs: list.length }))
})
await browser.close()
console.log(`saved ${saved} answers to ${OUT}`)
