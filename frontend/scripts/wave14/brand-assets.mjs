// Render the brand assets from the SVG sources with the installed Playwright (Edge channel).
// Usage: node scripts/wave14/brand-assets.mjs
// Writes public/og-image.png (1200x630), public/apple-touch-icon.png (180x180) and public/favicon-32.png (32x32).
import { chromium } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public')
const read = (f) => fs.readFileSync(path.join(pub, f), 'utf8')
const jobs = [
  { svg: 'og-image.svg', out: 'og-image.png', w: 1200, h: 630, scheme: 'dark' },
  { svg: 'favicon.svg', out: 'apple-touch-icon.png', w: 180, h: 180, scheme: 'light' },
  { svg: 'favicon.svg', out: 'favicon-32.png', w: 32, h: 32, scheme: 'light' },
]
const browser = await chromium.launch({ channel: 'msedge' })
const written = []
for (const j of jobs) {
  const ctx = await browser.newContext({ viewport: { width: j.w, height: j.h }, deviceScaleFactor: 1, colorScheme: j.scheme })
  const page = await ctx.newPage()
  const svg = read(j.svg).replace(/<svg([^>]*?)\swidth="\d+"\s+height="\d+"/, `<svg$1 width="${j.w}" height="${j.h}"`)
  await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent">${svg}</body></html>`)
  const file = path.join(pub, j.out)
  await page.screenshot({ path: file, type: 'png', omitBackground: true, clip: { x: 0, y: 0, width: j.w, height: j.h } })
  written.push(`${j.out} (${fs.statSync(file).size} bytes)`)
  await ctx.close()
}
await browser.close()
console.log('wrote', written.join(', '))
