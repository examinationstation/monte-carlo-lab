// Wave 13 screenshot capture. Usage (from frontend/): node scripts/wave13/screens.mjs <outDir> [baseUrl]
// Re-run after the redesign with another outDir (e.g. docs/screens/wave13/after) for a before/after comparison.
import { chromium } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..', '..', '..')
const out = path.resolve(process.cwd(), process.argv[2] ?? path.join(repo, 'docs/screens/wave13/before'))
const base = process.argv[3] ?? 'http://localhost:5173'
fs.mkdirSync(out, { recursive: true })

const meta = fs.readFileSync(path.join(repo, 'frontend/src/views/meta.ts'), 'utf8')
const VIEWS = [...meta.matchAll(/^\s{4}id: '([a-z]+)', label:/gm)].map((m) => m[1])
if (!VIEWS.length) throw new Error('no views parsed from meta.ts')

const SIZES = { desktop: { width: 1440, height: 900 }, mobile: { width: 375, height: 812 } }
const THEMES = ['dark', 'light']
const files = []
const failures = []

async function settle(page, extra = 1500) {
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.locator('.js-plotly-plot').first().waitFor({ timeout: 4000 }).catch(() => {})
  await page.waitForTimeout(extra)
}
async function shot(page, name, desc) {
  const file = `${name}.jpg`
  try {
    await page.screenshot({ path: path.join(out, file), fullPage: true, type: 'jpeg', quality: 70 })
    files.push([file, desc])
  } catch (e) { failures.push(`${file}: ${e.message}`) }
}
async function newCtx(browser, size, theme, intro = '1') {
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 1, reducedMotion: 'reduce' })
  await ctx.addInitScript(([t, i]) => {
    try { localStorage.setItem('omega-theme', t); localStorage.setItem('omega-intro-seen', i) } catch {}
  }, [theme, intro])
  return ctx
}
const go = async (page, id) => { await page.goto(`${base}/#/${id}`); await settle(page, 400) }
const runBtn = (page) => page.getByRole('button', { name: 'Run', exact: true })
async function runSim(page, symbol) {
  await go(page, 'simulate')
  const adv = page.getByRole('button', { name: /Advanced/ })
  if (await adv.count() && (await adv.getAttribute('aria-expanded')) !== 'true') await adv.click()
  await page.locator('#cb-seed').fill('42')
  if (symbol) await page.locator('#cb-symbol').fill(symbol)
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/simulate') && r.request().method() === 'POST', { timeout: 90000 }),
    runBtn(page).click(),
  ])
  return resp.status()
}

const browser = await chromium.launch({ channel: 'msedge' })
try {
  for (const [sname, size] of Object.entries(SIZES)) for (const theme of THEMES) {
    const tag = `${sname}-${theme}`
    // 1. every view, fresh load (empty state)
    {
      const ctx = await newCtx(browser, size, theme)
      const page = await ctx.newPage()
      for (const id of VIEWS) {
        await go(page, id)
        await settle(page)
        await shot(page, `view-${id}__${tag}`, `${id} view, first load`)
      }
      await ctx.close()
    }
    // 2. intro as a first visit (no seen flag, empty hash)
    // 3. after a default run (SPY, gbm, seed 42): states
    {
      const ctx = await newCtx(browser, size, theme)
      const page = await ctx.newPage()
      try {
        const status = await runSim(page)
        if (status !== 200) failures.push(`run status ${status} (${tag})`)
        await settle(page)
        await shot(page, `state-simulate-run__${tag}`, 'Simulate after a default run (seed 42)')
        for (const id of ['distribution', 'convergence', 'regime', 'compare']) {
          await page.evaluate((h) => { location.hash = h }, `#/${id}`)
          await settle(page)
          await shot(page, `state-${id}-after-run__${tag}`, `${id} after the Simulate run`)
        }
      } catch (e) { failures.push(`run flow ${tag}: ${e.message}`) }
      await ctx.close()
    }
    // 4. error state: invalid ticker
    {
      const ctx = await newCtx(browser, size, theme)
      const page = await ctx.newPage()
      try {
        await runSim(page, 'ZZZZNOTREAL')
        await settle(page, 800)
        await shot(page, `state-simulate-error__${tag}`, 'Simulate with invalid ticker ZZZZNOTREAL')
      } catch (e) { failures.push(`error flow ${tag}: ${e.message}`) }
      await ctx.close()
    }
    // 5. intro first-visit
    {
      const ctx = await newCtx(browser, size, theme, '0')
      const page = await ctx.newPage()
      await page.goto(`${base}/`)
      await settle(page)
      await shot(page, `state-first-visit-root__${tag}`, 'Root URL on a first visit (intro not yet seen)')
      await ctx.close()
    }
  }
} finally { await browser.close() }

const md = ['# Wave 13 screenshots', '', `Generated ${new Date().toISOString()} from ${base}. ${files.length} files.`, '',
  '| file | what |', '| --- | --- |', ...files.map(([f, d]) => `| ${f} | ${d} |`)]
if (failures.length) md.push('', '## Failures', ...failures.map((f) => `- ${f}`))
fs.writeFileSync(path.join(out, 'index.md'), md.join('\n') + '\n')
console.log(`${files.length} screenshots, ${failures.length} failures -> ${out}`)
failures.forEach((f) => console.log('FAIL', f))
