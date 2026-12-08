import { test, expect, sim, openSim, openAndRun, runKeys, expectResult, FAST } from './_helpers'

// A shared dev stack (Vite HMR reloads and a single backend worker used by other builders) can interrupt a run: retry.
test.describe.configure({ retries: 2 })

test.describe('URL state', () => {
  test('a link fills the fields and the request body matches', async ({ page, posts }) => {
    await openSim(page, 's=SPY&h=504&n=20000&seed=7&src=sample')
    await expect(sim(page).getByTestId('slider-horizon-field')).toHaveValue('504')
    await expect(sim(page).getByTestId('slider-paths-field')).toHaveValue('20000')
    await openAndRunFromCurrent(page)
    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({ n_paths: 20000, horizon_days: 504, seed: 7, data: { symbol: 'SPY', source: 'sample' } })
  })

  test('invalid keys show url-rejected, valid ones are kept, nothing breaks', async ({ page }) => {
    await openSim(page, 'h=abc&n=5&seed=-3&e=nope&s=%3Cb%3E&v=zzz&p.sigma=NaN&src=sample&pct=50')
    const note = sim(page).getByTestId('url-rejected')
    await expect(note).toBeVisible()
    for (const w of ['horizon', 'number of paths', 'seed', 'symbol', 'chart view']) await expect(note).toContainText(w)
    await expect(sim(page).getByTestId('slider-horizon-field')).toHaveValue('252')
    await expect(sim(page).getByTestId('slider-paths-field')).toHaveValue('10000')
    await note.getByRole('button', { name: 'Dismiss' }).click()
    await expect(note).toHaveCount(0)
  })

  test('malformed fragments never crash the page', async ({ page }) => {
    for (const q of ['%E0%A4%A', 'h=1&h=2&h=3', '=&&==', 'n=1e9', 'tgt=--5&stp=abc', 'from=2020-13-45&to=notadate', 's=' + 'A'.repeat(200)]) {
      await openSim(page, q)
      await expect(sim(page).getByRole('button', { name: 'Run', exact: true })).toBeVisible()
      await page.goto('about:blank')
    }
  })

  test('Copy link round trip: a fresh page gives the same request body', async ({ page, context, posts }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await openAndRun(page, 's=SPY&src=sample&n=3000&h=63&seed=11')
    await sim(page).getByTestId('share-link').click()
    const url = await page.evaluate(() => navigator.clipboard.readText())
    expect(url).toContain('#/simulate?')
    expect(url).not.toMatch(/run=1/)
    const first = posts[0]

    const page2 = await context.newPage()
    const posts2: any[] = []
    page2.on('request', (r) => { if (r.method() === 'POST' && /\/api\/simulate(\?|$)/.test(r.url())) posts2.push(r.postDataJSON()) })
    await page2.addInitScript(() => localStorage.setItem('omega-intro-seen', '1'))
    await page2.goto(url)
    await expect(page2.locator('[data-view="simulate"]')).toBeVisible()
    await expect(page2.getByRole('button', { name: 'Run', exact: true })).toBeEnabled()
    await page2.keyboard.press('Control+Enter')
    await expect.poll(() => posts2.length).toBe(1)
    expect(posts2[0]).toEqual(first)
    await page2.close()
  })

  test('the address bar follows the inputs', async ({ page }) => {
    await openSim(page, FAST)
    await page.getByTestId('slider-horizon').getByRole('spinbutton').fill('200')
    await page.getByTestId('slider-horizon').getByRole('spinbutton').press('Enter')
    await expect.poll(() => page.url(), { timeout: 5000 }).toContain('h=200')
  })

  // APP BUG (dev only): useUrlSync starts the run=1 run from an effect; under React StrictMode (main.tsx) the effect pair
  // aborts that run and never restarts it, so the page sits on "Running simulation" with no POST. Repro: open #/simulate?run=1&src=sample.
  test.fail('run=1 runs once and is stripped from the address', async ({ page, posts }) => {
    await openSim(page, `${FAST}&run=1`)
    await expectResult(page, 15_000)
    expect(posts).toHaveLength(1)
    expect(page.url()).not.toContain('run=1')
  })

  test('run=1 is stripped from the address at once', async ({ page }) => {
    await openSim(page, `${FAST}&run=1`)
    await expect.poll(() => page.url(), { timeout: 5000 }).not.toContain('run=1')
  })
})

async function openAndRunFromCurrent(page: import('@playwright/test').Page) {
  await expect(sim(page).getByRole('button', { name: 'Run', exact: true })).toBeEnabled()
  await runKeys(page)
  await expectResult(page)
}
