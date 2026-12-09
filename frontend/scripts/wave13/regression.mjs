// Wave 13 output regression capture.
//   node scripts/wave13/regression.mjs <outPath>                       capture -> JSON
//   node scripts/wave13/regression.mjs --compare <baseline.json> [--out <path>]   capture, compare, exit 1 on mismatch
// Env: UI_BASE (default http://localhost:5173), API_BASE (default http://localhost:8000).
import { chromium } from '@playwright/test'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const UI = process.env.UI_BASE ?? 'http://localhost:5173'
const API = process.env.API_BASE ?? 'http://localhost:8000'
const argv = process.argv.slice(2)
const cmpIdx = argv.indexOf('--compare')
const baselinePath = cmpIdx >= 0 ? argv[cmpIdx + 1] : null
const outIdx = argv.indexOf('--out')
const outPath = outIdx >= 0 ? argv[outIdx + 1] : cmpIdx < 0 ? argv[0] : null
if (cmpIdx < 0 && !outPath) { console.error('usage: regression.mjs <outPath> | --compare <baseline> [--out p]'); process.exit(2) }

// Fields that legitimately change on every run. Removed (at any depth) before hashing.
const VOLATILE_KEYS = new Set(['run_id', 'runtime_ms', 'created_at', 'finished_at', 'started_at', 'timestamp', 'duration_ms'])
const removed = new Set()
function strip(v, p = '') {
  if (Array.isArray(v)) return v.map((x) => strip(x, `${p}[]`))
  if (v && typeof v === 'object') {
    const o = {}
    for (const k of Object.keys(v).sort()) {
      if (VOLATILE_KEYS.has(k)) { removed.add(`${p}.${k}`.replace(/^\./, '')); continue }
      o[k] = strip(v[k], `${p}.${k}`)
    }
    return o
  }
  return v
}
const canon = (v) => JSON.stringify(strip(v))
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex')
const sortedReq = (v) => JSON.stringify((function s(x) {
  if (Array.isArray(x)) return x.map(s)
  if (x && typeof x === 'object') return Object.fromEntries(Object.keys(x).sort().map((k) => [k, s(x[k])]))
  return x
})(v))

const last = (a) => a[a.length - 1]
const keyNumbers = (r) => ({
  S0: r.S0, n_paths: r.n_paths, data_source: r.data?.source, data_last: r.data?.last, data_bars: r.data?.n_bars,
  median_final: last(r.quantiles.p50), p05_final: last(r.quantiles.p05), p95_final: last(r.quantiles.p95),
  stats: r.stats,
})

// ---------- a) UI path
async function uiPath() {
  const browser = await chromium.launch({ channel: 'msedge' })
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    await ctx.addInitScript(() => { try { localStorage.setItem('omega-theme', 'dark'); localStorage.setItem('omega-intro-seen', '1') } catch {} })
    const page = await ctx.newPage()
    const calls = []
    page.on('request', (rq) => {
      const u = new URL(rq.url())
      if (rq.method() === 'POST' && u.pathname.startsWith('/api/simulate')) calls.push({ url: u.pathname + u.search, body: rq.postDataJSON(), rq })
    })
    await page.goto(`${UI}/#/simulate`)
    await page.waitForLoadState('networkidle').catch(() => {})
    const adv = page.getByRole('button', { name: /Advanced/ })
    if (await adv.count() && (await adv.getAttribute('aria-expanded')) !== 'true') await adv.click()
    await page.locator('#cb-seed').fill('42')
    const formDefaults = {
      symbol: await page.locator('#cb-symbol').inputValue(), engine: await page.locator('#cb-engine').inputValue(),
      seed: await page.locator('#cb-seed').inputValue(), horizon: await page.locator('#cb-horizon').inputValue(),
      source: await page.locator('#cb-source').inputValue(),
    }
    const [resp] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/simulate') && !r.url().includes('estimate') && r.request().method() === 'POST', { timeout: 120000 }),
      page.getByRole('button', { name: 'Run', exact: true }).click(),
    ])
    const status = resp.status()
    let body; try { body = await resp.json() } catch (e) { console.error("resp", resp.url(), resp.status(), resp.headers()); throw e }
    const sim = calls.filter((c) => !c.url.includes('estimate'))
    const reqs = calls.map((c) => ({ url: c.url, request_sha256: sha(sortedReq(c.body)), request_body: JSON.parse(sortedReq(c.body)) }))
    return {
      form_defaults: formDefaults, status, endpoints_called: calls.map((c) => c.url),
      requests: reqs,
      response_sha256: sha(canon(body)), key_numbers: keyNumbers(body),
      uses_background: sim.some((c) => c.url.includes('background')),
    }
  } finally { await browser.close() }
}

// ---------- b) API path
const API_CASES = [
  { engine: 'gbm', seed: 42 }, { engine: 'merton', seed: 7 }, { engine: 'garch', seed: 123 }, { engine: 'bootstrap_block', seed: 2024 },
]
async function apiPath() {
  const out = []
  for (const c of API_CASES) {
    // data window pinned (end not "today") so the case is comparable on a later day.
    const req = { data: { symbol: 'SPY', start: '2016-01-04', end: '2025-12-31', source: 'auto' }, engine: c.engine, seed: c.seed, n_paths: 5000, horizon_days: 126, display_paths: 50 }
    let res = await fetch(`${API}/simulate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req) })
    let mode = 'sync'
    let body = await res.json()
    if (res.ok && body.status && !body.quantiles) { // job accepted: poll /runs/{id}
      mode = 'job'
      for (let i = 0; i < 240; i++) {
        await new Promise((r) => setTimeout(r, 500))
        const rr = await fetch(`${API}/runs/${body.run_id}`); const j = await rr.json()
        if (j.quantiles) { body = j; break }
      }
    }
    if (!res.ok || !body.quantiles) { out.push({ engine: c.engine, seed: c.seed, error: `HTTP ${res.status}: ${JSON.stringify(body).slice(0, 200)}` }); continue }
    out.push({ engine: c.engine, seed: c.seed, mode, request_sha256: sha(sortedReq(req)), request_body: JSON.parse(sortedReq(req)), response_sha256: sha(canon(body)), key_numbers: keyNumbers(body) })
  }
  return out
}

// ---------- compare helpers
function diff(a, b, p = '', acc = []) {
  if (acc.length >= 8) return acc
  if (JSON.stringify(a) === JSON.stringify(b)) return acc
  if (a && b && typeof a === 'object' && typeof b === 'object') for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diff(a[k], b[k], `${p}.${k}`, acc)
  else acc.push(`${p}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`)
  return acc
}

const ui = await uiPath()
const api = await apiPath()
const result = {
  generated_at_note: 'timestamp deliberately omitted so files are diffable',
  volatile_fields_removed: [...removed].sort(),
  hashing: 'sha256 of JSON with recursively sorted keys; response hashes exclude volatile_fields_removed (matched by key name at any depth)',
  ui, api,
}
const text = JSON.stringify(result, null, 2) + '\n'
if (outPath) { fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true }); fs.writeFileSync(outPath, text) }

if (!baselinePath) { console.log(`wrote ${outPath}`); process.exit(ui.status === 200 && api.every((a) => !a.error) ? 0 : 1) }

const base = JSON.parse(fs.readFileSync(baselinePath, 'utf8'))
const problems = [], warns = []
if (JSON.stringify(base.ui.requests.map((r) => r.request_sha256)) !== JSON.stringify(ui.requests.map((r) => r.request_sha256)))
  problems.push(`UI request body changed:\n  ${diff(base.ui.requests, ui.requests).join('\n  ')}`)
if (base.ui.endpoints_called.join() !== ui.endpoints_called.join()) problems.push(`UI endpoints: ${base.ui.endpoints_called} -> ${ui.endpoints_called}`)
if (base.ui.response_sha256 !== ui.response_sha256) {
  if (base.ui.key_numbers.data_last !== ui.key_numbers.data_last) warns.push(`UI response differs but market data moved on (data.last ${base.ui.key_numbers.data_last} -> ${ui.key_numbers.data_last}); not a failure`)
  else problems.push(`UI response hash changed:\n  ${diff(base.ui.key_numbers, ui.key_numbers).join('\n  ')}`)
}
for (const b of base.api) {
  const n = api.find((x) => x.engine === b.engine && x.seed === b.seed)
  if (!n) { problems.push(`API ${b.engine}: missing`); continue }
  if (n.error) { problems.push(`API ${b.engine}: ${n.error}`); continue }
  if (b.request_sha256 !== n.request_sha256) problems.push(`API ${b.engine}: request hash changed`)
  if (b.response_sha256 !== n.response_sha256) problems.push(`API ${b.engine}: response hash changed\n  ${diff(b.key_numbers, n.key_numbers).join('\n  ')}`)
}
warns.forEach((w) => console.log('WARN', w))
if (problems.length) { console.log('MISMATCH'); problems.forEach((p) => console.log(' -', p)); process.exit(1) }
console.log('OK: all regression hashes match', baselinePath)
