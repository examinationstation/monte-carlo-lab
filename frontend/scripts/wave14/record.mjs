// Short screen recording of the key Wave 14 interactions (1440x900, dark theme). Uses the browser's own screencast
// (CDP Page.startScreencast, no ffmpeg needed): JPEG frames plus a self-contained index.html player that replays them
// at their real timing. Usage (from frontend/, a server and the backend running):
//   node scripts/wave14/record.mjs <outDir> [baseUrl]
import { chromium } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const out = path.resolve(process.argv[2] ?? '../docs/screens/wave14/demo')
const base = process.argv[3] ?? 'http://localhost:5173'
fs.mkdirSync(path.join(out, 'frames'), { recursive: true })
for (const f of fs.readdirSync(path.join(out, 'frames'))) fs.unlinkSync(path.join(out, 'frames', f))
const browser = await chromium.launch({ channel: 'msedge' })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' })
const page = await ctx.newPage()
const cdp = await ctx.newCDPSession(page)
const frames = []
cdp.on('Page.screencastFrame', (f) => {
  const name = `f${String(frames.length).padStart(4, '0')}.jpg`
  fs.writeFileSync(path.join(out, 'frames', name), Buffer.from(f.data, 'base64'))
  frames.push({ name, t: f.metadata.timestamp })
  void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => undefined)
})
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 50, maxWidth: 960, maxHeight: 600, everyNthFrame: 2 })
const pause = (ms) => page.waitForTimeout(ms)
const glide = async (x0, y0, x1, y1, steps = 25, gap = 20) => {
  for (let i = 0; i <= steps; i++) { await page.mouse.move(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps); await pause(gap) }
}
const center = async (loc) => {
  await loc.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  const b = await loc.boundingBox()
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, b }
}

// 1. Dashboard opener: panels stagger in, the hero fan draws.
await page.goto(`${base}/#/`)
await page.getByTestId('hero-verdict').getByText(/simulated paths/).waitFor({ timeout: 90_000 })
await pause(2500)
// 2. Look ahead: 3 years, then back to 1 year (the fan morphs).
await page.getByRole('radio', { name: '3 years' }).click()
await page.getByTestId('hero-verdict').getByText('after 3 years').waitFor({ timeout: 60_000 })
await pause(2000)
await page.getByRole('radio', { name: '1 year' }).click()
await pause(2000)
// 3. Switch the asset from the watchlist.
await page.getByTestId('watch-row').nth(1).click()
await page.getByTestId('hero-caption').getByText('QQQ').waitFor({ timeout: 60_000 })
await pause(2000)
await page.getByTestId('watch-row').nth(0).click()
await pause(1500)
// 4. Into the simulator with the same settings.
await page.getByRole('link', { name: 'Run simulation' }).click()
const sim = page.locator('[data-view="simulate"]')
await sim.getByTestId('verdict').waitFor({ timeout: 90_000 })
await pause(2500)
// 5. Hover the fan: crosshair and percentile readout.
const chart = sim.getByTestId('sim-chart')
const c = await center(chart)
await glide(c.b.x + c.b.width * 0.55, c.y, c.b.x + c.b.width * 0.85, c.y - 40, 30, 30)
await pause(800)
// 6. Live re-run: drag the drift slider.
const drift = sim.getByTestId('slider-drift-range')
await drift.waitFor({ state: 'visible' })
const d = await center(drift)
await page.mouse.move(d.x, d.y)
await page.mouse.down()
await glide(d.x, d.y, d.x + d.b.width * 0.25, d.y, 40, 45)
await glide(d.x + d.b.width * 0.25, d.y, d.x - d.b.width * 0.1, d.y, 40, 45)
await page.mouse.up()
await pause(2500)
// 7. Views: Paths, Histogram, back to Fan.
const views = sim.getByRole('radiogroup', { name: 'Chart view' })
await views.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
for (const v of ['Paths', 'Histogram', 'Fan']) { await views.getByRole('radio', { name: v }).click(); await pause(2000) }
// 8. Compare with the previous run.
const cmp = sim.getByTestId('compare-toggle')
if ((await cmp.isVisible()) && (await cmp.isEnabled())) { await cmp.click(); await pause(2500); await cmp.click(); await pause(1000) }
// 9. Drag zoom on the fan, then double click to reset.
const z = await center(chart)
await page.mouse.move(z.b.x + z.b.width * 0.55, z.y)
await page.mouse.down()
await glide(z.b.x + z.b.width * 0.55, z.y, z.b.x + z.b.width * 0.75, z.y, 20, 25)
await page.mouse.up()
await pause(2000)
await page.mouse.dblclick(z.b.x + z.b.width * 0.65, z.y)
await pause(2000)

await cdp.send('Page.stopScreencast')
await ctx.close()
await browser.close()
const t0 = frames[0]?.t ?? 0
const list = frames.map((f) => ({ src: `frames/${f.name}`, ms: Math.round((f.t - t0) * 1000) }))
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Omega Lab, Wave 14 demo</title>
<style>body{margin:0;background:#0f0e0c;color:#e8e2d6;font:14px system-ui;display:grid;place-items:center;min-height:100vh;gap:12px}img{max-width:96vw;max-height:84vh;border:1px solid #2a2722;border-radius:8px}button{font:inherit;padding:6px 14px;background:#b8995f;border:0;border-radius:6px;cursor:pointer}</style>
<img id="v" alt="Recording of the Omega Lab dashboard and simulator"><div><button id="b">Pause</button> <span id="t"></span></div>
<script>const F=${JSON.stringify(list)};let i=0,on=true,h;const v=document.getElementById('v'),t=document.getElementById('t');
F.forEach(f=>{const im=new Image();im.src=f.src});
function step(){v.src=F[i].src;t.textContent=(F[i].ms/1000).toFixed(1)+' s of '+(F[F.length-1].ms/1000).toFixed(1)+' s';const n=(i+1)%F.length;h=setTimeout(()=>{i=n;if(on)step()},n?F[n].ms-F[i].ms:1500)}
document.getElementById('b').onclick=e=>{on=!on;e.target.textContent=on?'Pause':'Play';if(on)step();else clearTimeout(h)};step()</script></html>`
fs.writeFileSync(path.join(out, 'index.html'), html)
console.log('wrote', frames.length, 'frames,', list.at(-1)?.ms, 'ms, to', out)
