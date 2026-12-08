// Viewport-sized shots of our site, framed like the reference captures (refshots.mjs),
// for the blind appeal review. Usage: node scripts/wave14/appealshots.mjs <outDir> [baseUrl]
// Frame 1 = root URL on a first visit; frame 2 = Simulate after a default run (seed 42).
import { chromium } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const out = path.resolve(process.argv[2]); const base = process.argv[3] ?? 'http://localhost:5173'
fs.mkdirSync(out, { recursive: true })
const modes = [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]]
const browser = await chromium.launch({ channel: 'msedge' })
for (const scheme of ['light', 'dark']) for (const [m, viewport] of modes) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, colorScheme: scheme })
  await ctx.addInitScript((t) => { try { localStorage.setItem('omega-theme', t) } catch {} }, scheme)
  const page = await ctx.newPage()
  await page.goto(`${base}/`); await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(2500)
  await page.screenshot({ path: path.join(out, `oursite__${m}-${scheme}.jpg`), type: 'jpeg', quality: 80 })
  await page.evaluate(() => { localStorage.setItem('omega-intro-seen', '1'); location.hash = '#/simulate' })
  await page.waitForTimeout(800)
  const seed = page.locator('#cb-seed')
  if (!(await seed.isVisible().catch(() => false))) { const adv = page.getByRole('button', { name: /Advanced/ }).first(); if (await adv.count()) await adv.click() }
  if (await seed.isVisible().catch(() => false)) await seed.fill('42')
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/simulate') && r.request().method() === 'POST', { timeout: 90000 }).catch(() => null),
    page.getByRole('button', { name: 'Run', exact: true }).first().click().catch(() => page.keyboard.press('Control+Enter')),
  ])
  await page.waitForTimeout(3000)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(500)
  await page.screenshot({ path: path.join(out, `oursite__${m}-${scheme}-scroll.jpg`), type: 'jpeg', quality: 80 })
  await ctx.close()
  console.log('ok', m, scheme)
}
await browser.close()
