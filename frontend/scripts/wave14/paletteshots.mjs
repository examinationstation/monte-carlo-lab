// Shots of the three candidate palettes for the orchestrator's palette test (Wave 14).
// For each palette x light/dark x desktop/mobile: Home, Welcome and Simulate after a default run (seed 42).
// The palette comes from ?palette=<id> (lib/palette.ts persists it), so the same build serves all three.
// Usage: node scripts/wave14/paletteshots.mjs <outDir> [baseUrl]
// Output: <outDir>/<palette>__<home|welcome|simulate>__<desktop|mobile>-<light|dark>.jpg
import { chromium } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const out = path.resolve(process.argv[2] ?? '')
if (!process.argv[2]) {
  console.error('usage: node scripts/wave14/paletteshots.mjs <outDir> [baseUrl]')
  process.exit(1)
}
const base = (process.argv[3] ?? 'http://localhost:5173').replace(/\/$/, '')
fs.mkdirSync(out, { recursive: true })

const PALETTES = ['ledger', 'linen', 'harbor']
const modes = [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]]
const settle = (page, ms) => page.waitForTimeout(ms)

const browser = await chromium.launch({ channel: 'msedge' })
try {
  for (const palette of PALETTES) {
    for (const scheme of ['light', 'dark']) {
      for (const [mode, viewport] of modes) {
        const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, colorScheme: scheme })
        await ctx.addInitScript(([t, p]) => {
          try {
            localStorage.setItem('omega-theme', t)
            localStorage.setItem('omega-palette', p)
            localStorage.setItem('omega-intro-seen', '1')
          } catch { /* storage blocked */ }
        }, [scheme, palette])
        const page = await ctx.newPage()
        const shot = (name) => page.screenshot({ path: path.join(out, `${palette}__${name}__${mode}-${scheme}.jpg`), type: 'jpeg', quality: 85 })

        // Home and Welcome: the palette is also passed in the hash query so the URL path is the one a tester would share.
        await page.goto(`${base}/?palette=${palette}#/home`)
        await page.waitForLoadState('networkidle').catch(() => {})
        await settle(page, 1500)
        await shot('home')

        await page.evaluate((p) => { location.hash = `#/intro?palette=${p}` }, palette)
        await settle(page, 2000)
        await shot('welcome')

        await page.evaluate((p) => { location.hash = `#/simulate?palette=${p}` }, palette)
        await settle(page, 800)
        const seed = page.locator('#cb-seed')
        if (!(await seed.isVisible().catch(() => false))) {
          const adv = page.getByRole('button', { name: /Advanced/ }).first()
          if (await adv.count()) await adv.click().catch(() => {})
        }
        if (await seed.isVisible().catch(() => false)) await seed.fill('42')
        await Promise.all([
          page.waitForResponse((r) => r.url().includes('/api/simulate') && r.request().method() === 'POST', { timeout: 90000 }).catch(() => null),
          page.getByRole('button', { name: 'Run', exact: true }).first().click().catch(() => page.keyboard.press('Control+Enter')),
        ])
        await settle(page, 3000)
        await page.evaluate(() => window.scrollTo(0, 0))
        await settle(page, 400)
        await shot('simulate')

        const applied = await page.evaluate(() => document.documentElement.getAttribute('data-palette'))
        const expected = palette === 'ledger' ? null : palette
        if (applied !== expected) console.warn(`warning: ${palette} ${mode} ${scheme}: html[data-palette] is ${applied}, expected ${expected}`)
        await ctx.close()
        console.log('ok', palette, mode, scheme)
      }
    }
  }
} finally {
  await browser.close()
}
