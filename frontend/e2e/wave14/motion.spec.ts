import { test, expect, sim, openSim, openAndRun, runKeys, expectResult, chartBox, viewToggle, rectOf, FAST } from './_helpers'

// A shared dev stack (Vite HMR reloads and a single backend worker used by other builders) can interrupt a run: retry.
test.describe.configure({ retries: 2 })

test.describe('reduced motion', () => {
  test('the page is usable, numbers are final at once, no transform animations', async ({ page }) => {
    await openSim(page, FAST, { reduced: true })
    expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true)
    await runKeys(page)
    await expectResult(page)
    // Final text immediately: two reads a frame apart are identical (no count up in flight).
    const a = await sim(page).getByTestId('stat-card').allInnerTexts()
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(0)))))
    const b = await sim(page).getByTestId('stat-card').allInnerTexts()
    expect(b).toEqual(a)
    expect(a.join(' ')).not.toMatch(/\b0\.0%.*Chance/)
    // The verdict is fully opaque at once (no fade in).
    expect(await sim(page).getByTestId('verdict').evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
    // No running transform animations anywhere.
    const running = await page.evaluate(() =>
      document.getAnimations().filter((an) => {
        const kf = (an.effect as KeyframeEffect | null)?.getKeyframes?.() ?? []
        return an.playState === 'running' && kf.some((k) => 'transform' in k || 'translate' in k || 'scale' in k || 'rotate' in k)
      }).length,
    )
    expect(running).toBe(0)
  })

  test('hover and press do not transform; the chart reveal is not clipped', async ({ page }) => {
    await openAndRun(page, FAST, { reduced: true })
    const rb = sim(page).getByRole('button', { name: 'Run', exact: true })
    await rb.hover()
    await page.waitForTimeout(300)
    expect(await rb.evaluate((el) => getComputedStyle(el).transform)).toBe('none')
    const card = sim(page).getByTestId('stat-card').first()
    await card.hover()
    await page.waitForTimeout(300)
    expect(await card.evaluate((el) => getComputedStyle(el).transform)).toBe('none')
    const box = chartBox(page)
    const reveal = await box.locator('> div').first().evaluate((el) => (el as HTMLElement).style.clipPath)
    expect(reveal).toBe('inset(0px)') // fully revealed, no draw in
  })

  test('views and interactions work with reduced motion', async ({ page }) => {
    await openAndRun(page, FAST, { reduced: true })
    for (const v of ['Paths', 'Histogram', 'Fan']) {
      await viewToggle(page).getByRole('radio', { name: v, exact: true }).click()
      await expect(viewToggle(page).getByRole('radio', { name: v, exact: true })).toBeChecked()
    }
    const b = await rectOf(chartBox(page))
    await page.mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.5)
    await expect(sim(page).getByTestId('chart-tooltip')).toBeVisible()
  })
})

test('welcome hero CTA goes to the simulator with run=1', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.removeItem('omega-intro-seen'))
  await page.goto('/#/intro')
  const cta = page.getByTestId('hero-cta')
  await expect(cta).toBeVisible()
  await expect(cta).toHaveAttribute('href', '#/simulate?run=1')
})
