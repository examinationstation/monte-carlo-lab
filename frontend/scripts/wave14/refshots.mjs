// Capture public reference sites for the Wave 14 blind appeal review.
// Usage: node scripts/wave14/refshots.mjs <outDir>
import { chromium } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

const out = process.argv[2]
const sites = [
  ['portfoliovisualizer', 'https://www.portfoliovisualizer.com/monte-carlo-simulation'],
  ['ficalc', 'https://ficalc.app/'],
  ['tradingview', 'https://www.tradingview.com/chart/?symbol=AMEX%3ASPY'],
  ['robinhood', 'https://robinhood.com/us/en/'],
  ['stripe', 'https://stripe.com/'],
  ['linear', 'https://linear.app/'],
]
const modes = [
  ['desktop', { width: 1440, height: 900 }, false],
  ['mobile', { width: 390, height: 844 }, true],
]
const log = []
const browser = await chromium.launch({ channel: 'msedge' })
for (const [name, url] of sites) {
  for (const scheme of ['light', 'dark']) {
    for (const [m, viewport, isMobile] of modes) {
      const ctx = await browser.newContext({ viewport, isMobile, hasTouch: isMobile, colorScheme: scheme, deviceScaleFactor: 1 })
      const page = await ctx.newPage()
      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 })
        await page.waitForTimeout(6000)
        for (const label of ['Reject all', 'Deny Non-Essential', "Don't allow", 'Decline', 'Reject', 'Necessary only', 'Only necessary']) {
          const b = page.getByRole('button', { name: label, exact: false }).first()
          if (await b.isVisible().catch(() => false)) { await b.click().catch(() => {}); break }
        }
        await page.waitForTimeout(800)
        const f = join(out, `${name}__${m}-${scheme}.jpg`)
        await page.screenshot({ path: f, type: 'jpeg', quality: 80 })
        await page.mouse.wheel(0, viewport.height)
        await page.waitForTimeout(1500)
        await page.screenshot({ path: join(out, `${name}__${m}-${scheme}-scroll.jpg`), type: 'jpeg', quality: 80 })
        log.push(`ok ${name} ${m} ${scheme}`)
      } catch (e) {
        log.push(`FAIL ${name} ${m} ${scheme}: ${String(e).slice(0, 120)}`)
      }
      await ctx.close()
    }
  }
}
await browser.close()
writeFileSync(join(out, 'log.txt'), log.join('\n'))
console.log(log.join('\n'))
