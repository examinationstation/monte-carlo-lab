import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { expect, test } from '@playwright/test'

// A snapshot build (VITE_SNAPSHOT=1, built into frontend/dist-snapshot by `node scripts/build-snapshot.mjs`) replays the
// recorded default simulation from files. Auto update has no meaning there (nothing new can run), so it is hidden.
// The site is served by a tiny static server started inside this test (no dev server is touched).

const ROOT = path.resolve('dist-snapshot')
const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png' }

test.skip(!fs.existsSync(path.join(ROOT, 'index.html')), 'dist-snapshot is not built (run node scripts/build-snapshot.mjs)')

test('snapshot build replays the default simulation and hides Auto update', async ({ page }) => {
  test.setTimeout(120_000)
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url ?? '/').split('?')[0])
    const file = path.join(ROOT, url === '/' ? 'index.html' : url)
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404).end()
      return
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' })
    fs.createReadStream(file).pipe(res)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as AddressInfo).port
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  try {
    await page.addInitScript(() => localStorage.setItem('omega-intro-seen', '1'))
    await page.goto(`http://127.0.0.1:${port}/#/simulate`)
    const sim = page.locator('[data-view="simulate"]')
    await expect(sim).toBeVisible()
    await expect(sim.getByRole('switch', { name: 'Auto update' })).toHaveCount(0)
    await sim.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(sim.getByTestId('stat-card')).toHaveCount(4, { timeout: 60_000 })
    await expect(sim.getByTestId('sim-chart').locator('.js-plotly-plot')).toHaveCount(1)
    await expect(sim.getByTestId('prob-below-start')).toContainText('%')
    await expect(sim.getByRole('switch', { name: 'Auto update' })).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    await new Promise((r) => server.close(r))
  }
})
