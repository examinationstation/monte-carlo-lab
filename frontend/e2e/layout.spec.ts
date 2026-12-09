import { expect, test, type Page } from '@playwright/test'
import { allowed } from './screens/_helpers'

/**
 * Layout checks for the "Atrium" shell (Wave 10): every view renders at the four design widths in both
 * themes with no horizontal page scroll and no uncaught page errors; there is no sidebar; the floating top bar's
 * mega menus open on hover and click and close on Esc; the theme toggle persists; the Ctrl+K palette navigates;
 * the mobile sheet slides down from the top; the disclaimer is on every view. One pass runs with motion ON.
 * Plain @playwright/test on purpose (the shared fixture marks the intro as seen, and one test here needs a first visit):
 * uncaught page errors AND console errors and warnings (outside the allow list in screens/_helpers.ts) are asserted.
 */

const VIEWS = [
  'home', 'intro', 'simulate', 'distribution', 'compare', 'convergence', 'regime',
  'forecast', 'backtest', 'optimiser', 'gallery', 'history', 'console',
] as const
type ViewId = (typeof VIEWS)[number]
type Theme = 'dark' | 'light'

const THEME_KEY = 'omega-theme'
const SUBSET: ViewId[] = ['home', 'simulate', 'backtest', 'history'] // 768 and 1280 px
const HEIGHT = 900

async function backendReady(page: Page) {
  await expect
    .poll(async () => (await page.request.get('/api/health').catch(() => null))?.status() ?? 0, { timeout: 60_000 })
    .toBe(200)
}

const pageErrors = new WeakMap<Page, string[]>()
test.beforeEach(async ({ page }) => {
  const errs: string[] = []
  pageErrors.set(page, errs)
  page.on('pageerror', (e) => errs.push(e.message))
  page.on('console', (m) => {
    if (m.type() !== 'error' && m.type() !== 'warning') return
    if (!allowed(m.text(), m.location()?.url ?? '')) errs.push(`console ${m.type()}: ${m.text()}`)
  })
})
test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page) ?? [], 'uncaught page errors, console errors and warnings').toEqual([])
})

async function setTheme(page: Page, theme: Theme) {
  await page.addInitScript(([k, v]) => {
    try {
      if (!localStorage.getItem(k)) localStorage.setItem(k, v)
      localStorage.setItem('omega-intro-seen', '1') // never a first visit (Wave 12 intro gate)
    } catch { /* ignore */ }
  }, [THEME_KEY, theme] as const)
}

async function openAt(page: Page, id: ViewId, width: number) {
  await page.setViewportSize({ width, height: HEIGHT })
  await page.emulateMedia({ reducedMotion: 'reduce' }) // Wave 9: no scroll reveals or animated backdrop in layout checks
  await page.goto(`/#/${id}`)
  await expect(page.locator(`[data-view="${id}"]`)).toBeVisible()
  await page.waitForTimeout(400) // let fonts, the view fade and lazy charts settle
}

async function noHorizontalScroll(page: Page, label: string) {
  const m = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    cw: document.documentElement.clientWidth,
    bw: document.body.scrollWidth,
  }))
  expect(m.sw, `${label}: documentElement.scrollWidth ${m.sw} > clientWidth ${m.cw}`).toBeLessThanOrEqual(m.cw)
  expect(m.bw, `${label}: body.scrollWidth ${m.bw} > clientWidth ${m.cw}`).toBeLessThanOrEqual(m.cw)
}

async function checkView(page: Page, id: ViewId, theme: Theme, width: number) {
  const label = `${id} ${theme} ${width}px`
  await openAt(page, id, width)
  expect(await page.locator('html').getAttribute('data-theme'), `${label}: theme attribute`).toBe(theme)
  await expect(page.locator(`[data-view="${id}"] h1`).first(), `${label}: h1`).toBeVisible()
  await noHorizontalScroll(page, label)
  // The disclaimer: the global footer says Not investment advice on every view.
  await expect(page.locator('footer').getByText(/not investment advice/i).first(), `${label}: disclaimer`).toBeVisible()
}

test.describe('every view: no horizontal scroll, no page errors (375 and 1440, both themes)', () => {
  test.beforeAll(async ({ browser }) => {
    // Warm up a cold Vite (dependency optimiser, lazy chunks) and the Home data, so the first
    // real test is not charged for it.
    const page = await browser.newPage({ baseURL: 'http://localhost:5173' })
    try {
      await backendReady(page)
      await page.goto('/#/home')
      await page.locator('[data-view="home"] h1').first().waitFor({ timeout: 90_000 }).catch(() => undefined)
    } finally {
      await page.close()
    }
  })
  test.beforeEach(async ({ page }) => {
    await backendReady(page)
  })
  for (const theme of ['dark', 'light'] as const) {
    for (const id of VIEWS) {
      test(`${id} / ${theme}`, async ({ page }) => {
        test.setTimeout(120_000)
        await setTheme(page, theme)
        for (const width of [375, 1440]) await checkView(page, id, theme, width)
      })
    }
  }
})

test.describe('subset at 768 and 1280 px, both themes', () => {
  test.beforeEach(async ({ page }) => {
    await backendReady(page)
  })
  for (const theme of ['dark', 'light'] as const) {
    for (const id of SUBSET) {
      test(`${id} / ${theme}`, async ({ page }) => {
        await setTheme(page, theme)
        for (const width of [768, 1280]) await checkView(page, id, theme, width)
      })
    }
  }
})

test.describe('disclaimer on every view', () => {
  test('each view carries a disclaimer inside the page itself (the Research only pill) and the footer says not investment advice', async ({ page }) => {
    await backendReady(page)
    await page.setViewportSize({ width: 1280, height: HEIGHT })
    await page.goto('/#/home')
    for (const id of VIEWS) {
      await page.evaluate((v) => { location.hash = `/${v}` }, id)
      const v = page.locator(`[data-view="${id}"]`)
      await expect(v).toBeVisible()
      await expect(v.getByText(/research only|not investment advice/i).first(), `${id}: in-view disclaimer`).toBeVisible() // the pill, or a view's own line
      await expect(page.locator('footer').getByText(/not investment advice/i), `${id}: footer disclaimer`).toBeVisible()
    }
  })
})

test.describe('shell behaviour', () => {
  test('a first visit to the bare URL lands on the Dashboard (the intro is no longer a first visit gate)', async ({ page }) => {
    await backendReady(page)
    await page.addInitScript(() => localStorage.removeItem('omega-intro-seen'))
    await page.goto('/')
    await expect(page.locator('[data-view="home"]')).toBeVisible()
    await expect(page.locator('[data-view="intro"]')).toHaveCount(0)
  })

  test('the default view is the Dashboard', async ({ page }) => {
    await backendReady(page)
    await page.addInitScript(() => localStorage.setItem('omega-intro-seen', '1'))
    await page.goto('/')
    await expect(page.locator('[data-view="home"]')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Dashboard', exact: true }).first()).toHaveAttribute('aria-current', 'page')
  })

  test('the top bar has Dashboard and Gallery links and four group dropdowns; old hash routes still work', async ({ page }) => {
    await backendReady(page)
    await page.setViewportSize({ width: 1440, height: HEIGHT })
    await page.goto('/#/home')
    const nav = page.getByRole('navigation', { name: 'Views' })
    for (const name of ['Dashboard', 'Gallery']) await expect(nav.getByRole('link', { name, exact: true })).toBeVisible()
    for (const name of ['Simulate', 'Predict', 'Strategy', 'Workspace']) await expect(nav.getByRole('button', { name, exact: true })).toBeVisible()
    // Each dropdown lists its views with their full names.
    const expected: Record<string, string[]> = {
      Simulate: ['Path Fan', 'Distribution', 'Engine Compare', 'Convergence', 'Regime'],
      Predict: ['Forecast Lab'],
      Strategy: ['Backtest Studio', 'Optimiser'],
      Workspace: ['Gallery', 'Run History', 'Console'],
    }
    for (const [group, names] of Object.entries(expected)) {
      await nav.getByRole('button', { name: group, exact: true }).click()
      const menu = page.getByTestId('mega-menu')
      await expect(menu).toBeVisible()
      for (const n of names) await expect(menu.getByRole('link', { name: new RegExp(n) }).first()).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(menu).toHaveCount(0)
    }
    await nav.getByRole('button', { name: 'Predict', exact: true }).click()
    await page.getByTestId('mega-menu').getByRole('link', { name: /Forecast Lab/ }).click()
    await expect(page.locator('[data-view="forecast"]')).toBeVisible()
    expect(new URL(page.url()).hash).toBe('#/forecast')
    await expect(page.getByTestId('mega-menu')).toHaveCount(0) // choosing a card closes the menu
    await expect(nav.getByRole('button', { name: 'Predict', exact: true })).toHaveAttribute('data-active', 'true')
    await nav.getByRole('link', { name: 'Gallery', exact: true }).click()
    await expect(page.locator('[data-view="gallery"]')).toBeVisible()
  })

  test('the theme toggle switches and persists across a reload', async ({ page }) => {
    await backendReady(page)
    await page.addInitScript(() => {
      try {
        if (!sessionStorage.getItem('e2e-seeded')) {
          localStorage.setItem('omega-theme', 'dark')
          sessionStorage.setItem('e2e-seeded', '1')
        }
      } catch { /* ignore */ }
    })
    await page.setViewportSize({ width: 1440, height: HEIGHT })
    await page.goto('/#/home')
    const html = page.locator('html')
    await expect(html).toHaveAttribute('data-theme', 'dark')
    await page.getByRole('button', { name: 'Toggle theme' }).click()
    await expect(html).toHaveAttribute('data-theme', 'light')
    expect(await page.evaluate(() => localStorage.getItem('omega-theme'))).toBe('light')
    await page.reload()
    await expect(page.locator('[data-view="home"]')).toBeVisible()
    await expect(html).toHaveAttribute('data-theme', 'light')
    await page.getByRole('button', { name: 'Toggle theme' }).click()
    await expect(html).toHaveAttribute('data-theme', 'dark')
    await page.reload()
    await expect(html).toHaveAttribute('data-theme', 'dark')
  })

  // Wave 14 (intended change): on desktop the merged "Search symbol" field (id global-symbol) replaces the Ctrl K button. Ctrl+K focuses it
  // and its list holds tickers, matching commands and an "All commands" row that opens the full palette dialog.
  test('Ctrl+K focuses the Search symbol field, "forecast" lists the command, choosing it goes to Forecast Lab, Escape closes the list', async ({ page }) => {
    await backendReady(page)
    await page.setViewportSize({ width: 1440, height: HEIGHT })
    await page.goto('/#/home')
    await expect(page.locator('[data-view="home"]')).toBeVisible()
    await page.locator('body').click({ position: { x: 700, y: 5 } })
    await page.keyboard.press('Control+k')
    const field = page.getByRole('combobox', { name: 'Search symbol' })
    await expect(field).toBeFocused()
    await expect(page.getByRole('dialog', { name: 'Command palette' })).toHaveCount(0)
    await field.fill('forecast')
    const list = page.getByRole('listbox', { name: 'Symbol and command suggestions' })
    const opt = list.getByRole('option').filter({ hasText: /Forecast Lab/i }).first()
    await expect(opt).toBeVisible()
    await opt.click()
    await expect(page.locator('[data-view="forecast"]')).toBeVisible()
    expect(new URL(page.url()).hash).toBe('#/forecast')

    await page.keyboard.press('Control+k')
    await expect(field).toBeFocused()
    await field.fill('regime')
    await expect(list).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(list).toHaveCount(0)
    expect(new URL(page.url()).hash).toBe('#/forecast')
  })

  test('the "All commands" row opens the full palette: "forecast" + Enter goes to Forecast Lab, Escape closes it', async ({ page }) => {
    await backendReady(page)
    await page.setViewportSize({ width: 1440, height: HEIGHT })
    await page.goto('/#/home')
    await expect(page.locator('[data-view="home"]')).toBeVisible()
    await page.locator('body').click({ position: { x: 700, y: 5 } })
    await page.keyboard.press('Control+k')
    const field = page.getByRole('combobox', { name: 'Search symbol' })
    await field.fill('forecast')
    await page.getByRole('listbox', { name: 'Symbol and command suggestions' }).getByRole('option', { name: /All commands/i }).click()
    const dialog = page.getByRole('dialog', { name: 'Command palette' })
    await expect(dialog).toBeVisible()
    const input = dialog.getByRole('combobox', { name: 'Search commands' })
    await expect(input).toBeFocused()
    await input.fill('forecast')
    await expect(dialog.getByRole('option').first()).toContainText(/forecast/i)
    await page.keyboard.press('Enter')
    await expect(dialog).toHaveCount(0)
    await expect(page.locator('[data-view="forecast"]')).toBeVisible()
    expect(new URL(page.url()).hash).toBe('#/forecast')
  })

  test('below 640 px the Search commands icon button opens the palette dialog and the field is hidden', async ({ page }) => {
    await backendReady(page)
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/#/home')
    await expect(page.locator('[data-view="home"]')).toBeVisible()
    await expect(page.getByRole('combobox', { name: 'Search symbol' })).toBeHidden()
    await page.getByRole('button', { name: 'Search commands' }).click()
    const dialog = page.getByRole('dialog', { name: 'Command palette' })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('combobox', { name: 'Search commands' }).fill('forecast')
    await page.keyboard.press('Enter')
    await expect(page.locator('[data-view="forecast"]')).toBeVisible()
    await expect(dialog).toHaveCount(0)
  })

  test('there is no sidebar: no aside, no vertical navigation column at x < 300 px, at 375, 768 and 1440', async ({ page }) => {
    await backendReady(page)
    for (const width of [375, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/#/home')
      await expect(page.locator('[data-view="home"]')).toBeVisible()
      expect(await page.locator('aside, #app-sidebar').count(), `${width}px: aside elements`).toBe(0)
      const columns = await page.evaluate(() =>
        Array.from(document.querySelectorAll('nav, [role="navigation"]'))
          .map((n) => (n as HTMLElement).getBoundingClientRect())
          .filter((r) => r.width > 0 && r.left < 300 && r.height > window.innerHeight * 0.5 && r.width < window.innerWidth * 0.6)
          .length,
      )
      expect(columns, `${width}px: a tall navigation column at the left edge`).toBe(0)
      // The bar is a floating pill at the top, not attached to the edges.
      const bar = (await page.getByTestId('top-bar').boundingBox())!
      expect(bar.y, `${width}px: bar top`).toBeLessThan(40)
      expect(bar.height, `${width}px: bar height`).toBeLessThan(90)
    }
  })

  test('mega menu: hover opens it after a delay, click toggles, Esc closes and returns focus, arrow keys move', async ({ page }) => {
    await backendReady(page)
    await page.setViewportSize({ width: 1440, height: HEIGHT })
    await page.goto('/#/home')
    await expect(page.locator('[data-view="home"]')).toBeVisible()
    const nav = page.getByRole('navigation', { name: 'Views' })
    const sim = nav.getByRole('button', { name: 'Simulate', exact: true })
    const menu = page.getByTestId('mega-menu')

    // hover, after a delay (not on the first frame)
    await sim.hover()
    await expect(menu).toHaveCount(0)
    await expect(menu).toBeVisible({ timeout: 2000 })
    await expect(sim).toHaveAttribute('aria-expanded', 'true')
    expect(await sim.getAttribute('aria-controls')).toBe(await menu.getAttribute('id'))
    // moving into the panel keeps it open; moving far away closes it
    await menu.hover()
    await page.waitForTimeout(500)
    await expect(menu).toBeVisible()
    await page.mouse.move(700, 700)
    await expect(menu).toHaveCount(0, { timeout: 2000 })

    // click toggles
    await sim.click()
    await expect(menu).toBeVisible()
    await page.mouse.move(700, 700)
    await page.waitForTimeout(500)
    await expect(menu).toBeVisible() // a click keeps it open until clicked again or dismissed
    await sim.click()
    await expect(menu).toHaveCount(0)

    // keyboard: ArrowDown opens and focuses the first card, arrows move, Escape closes and refocuses the trigger
    await sim.focus()
    await page.keyboard.press('ArrowDown')
    await expect(menu).toBeVisible()
    const cards = menu.getByRole('link')
    await expect(cards.first()).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(cards.nth(1)).toBeFocused()
    await page.keyboard.press('End')
    await expect(cards.last()).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(sim).toBeFocused()
    // ArrowRight on a trigger moves to the next top level item
    await page.keyboard.press('ArrowRight')
    await expect(nav.getByRole('button', { name: 'Predict', exact: true })).toBeFocused()

    // outside click closes
    await sim.click()
    await expect(menu).toBeVisible()
    await page.mouse.click(700, 600)
    await expect(menu).toHaveCount(0)
  })

  test('mega menu is a portal: it is not clipped by the glass bar, and sits below it', async ({ page }) => {
    await backendReady(page)
    await page.setViewportSize({ width: 1440, height: HEIGHT })
    await page.goto('/#/home')
    await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Strategy', exact: true }).click()
    const menu = page.getByTestId('mega-menu')
    await expect(menu).toBeVisible()
    expect(await menu.evaluate((el) => el.parentElement === document.body)).toBe(true)
    const bar = (await page.getByTestId('top-bar').boundingBox())!
    const m = (await menu.boundingBox())!
    expect(m.y).toBeGreaterThanOrEqual(bar.y + bar.height - 1)
    expect(m.x).toBeGreaterThanOrEqual(0)
    expect(m.x + m.width).toBeLessThanOrEqual(1440)
  })

  test('at 375 px a menu button opens a full screen sheet from the top; accordion groups; a link closes it', async ({ page }) => {
    await backendReady(page)
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/#/home')
    await expect(page.locator('[data-view="home"]')).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Views' })).toHaveCount(0)
    const open = page.getByRole('button', { name: 'Open menu' })
    await expect(open).toHaveAttribute('aria-expanded', 'false')
    await open.click()
    const sheet = page.getByTestId('mobile-sheet')
    await expect(sheet).toBeVisible()
    await page.waitForTimeout(500) // the slide down
    const b = (await sheet.boundingBox())!
    expect(Math.round(b.x), 'sheet left').toBe(0)
    expect(Math.round(b.y), 'sheet top').toBe(0)
    expect(Math.round(b.width), 'sheet width').toBe(375)
    expect(Math.round(b.height), 'sheet height').toBe(812)
    const nav = sheet.getByRole('navigation', { name: 'Views' })
    const strategy = nav.getByRole('button', { name: /^Strategy/ })
    await strategy.click()
    await expect(strategy).toHaveAttribute('aria-expanded', 'true')
    await expect(nav.getByRole('link', { name: /Backtest Studio/ })).toBeVisible()
    // Esc closes it
    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
    // Open again, choose a link: navigates and closes.
    await open.click()
    await sheet.getByRole('button', { name: /^Workspace/ }).click()
    await sheet.getByRole('link', { name: /Run History/ }).click()
    await expect(page.locator('[data-view="history"]')).toBeVisible()
    await expect(sheet).toHaveCount(0)
    // No horizontal scroll with the sheet closed again.
    await noHorizontalScroll(page, 'after the sheet')
  })
})

/** Run Path Fan once (defaults) and wait for the results. Animations are ON (no reduced-motion emulation): the
 * view-in animation and reveals are exactly what used to trap `position: fixed` descendants. */
async function simulateWithResults(page: Page, theme: Theme) {
  await backendReady(page)
  await setTheme(page, theme)
  await page.setViewportSize({ width: 1440, height: HEIGHT })
  await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: theme })
  await page.goto('/#/simulate')
  const sim = page.locator('[data-view="simulate"]')
  await expect(sim).toBeVisible()
  await sim.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(sim.getByTestId('stat-card')).toHaveCount(4, { timeout: 90_000 })
  await page.waitForTimeout(1200) // let the reveals finish
  return sim
}

test.describe('page sections and Jump to (motion ON)', () => {
  for (const theme of ['dark', 'light'] as const) {
    test(`${theme}: every page has an eyebrow label above its h1, labelled section tabs, and a Jump to dropdown that scrolls; no dot rail`, async ({ page }) => {
      test.setTimeout(150_000)
      // Wave 13: the Simulate view is one screen and has no sections; Distribution (same result) still has section tabs.
      await simulateWithResults(page, theme)
      await page.evaluate(() => { location.hash = '/distribution' })
      const sim = page.locator('[data-view="distribution"]')
      await expect(sim).toBeVisible()
      await page.waitForTimeout(1200)
      await expect(page.getByRole('navigation', { name: 'On this page' })).toHaveCount(0)
      await expect(sim.getByTestId('page-eyebrow')).toHaveText('Simulate')
      expect(await sim.getByTestId('section-tab').count()).toBeGreaterThanOrEqual(2)
      const jump = sim.getByRole('button', { name: /Jump to/ })
      await expect(jump).toBeVisible()
      await jump.click()
      const menu = page.getByRole('menu', { name: 'Sections on this page' })
      await expect(menu).toBeVisible()
      expect(await menu.evaluate((el) => el.parentElement === document.body)).toBe(true) // portal
      const items = menu.getByRole('menuitem')
      const n = await items.count()
      expect(n).toBeGreaterThanOrEqual(2)
      await items.nth(n - 1).click()
      await expect(menu).toHaveCount(0)
      await page.waitForTimeout(900)
      expect(await page.evaluate(() => window.scrollY), 'the page scrolled to the section').toBeGreaterThan(100)
      // the bar never overlaps the section it jumped to (scroll margin)
      const bar = (await page.getByTestId('top-bar').boundingBox())!
      // Choosing an item focuses its section (without scrolling again): its top is at or below the bar.
      const top = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.closest('[data-section]')?.getBoundingClientRect().top ?? 9999)
      expect(top, 'the jumped to section starts below the floating bar').toBeGreaterThanOrEqual(bar.y + bar.height - 40)
    })
  }

  test('motion ON: every view still has no horizontal scroll at 1440 and 375, and no fixed element is trapped by an animated ancestor', async ({ page }) => {
    test.setTimeout(240_000)
    await backendReady(page)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    for (const width of [1440, 375]) {
      await page.setViewportSize({ width, height: HEIGHT })
      for (const id of VIEWS) {
        await page.goto(`/#/${id}`)
        await expect(page.locator(`[data-view="${id}"] h1`).first()).toBeVisible()
        await page.waitForTimeout(700)
        await noHorizontalScroll(page, `motion on: ${id} ${width}px`)
        // after the view animation settles no ancestor of the page keeps a transform or filter
        const trapped = await page.evaluate((v) => {
          let el: HTMLElement | null = document.querySelector(`[data-view="${v}"]`)
          const bad: string[] = []
          while (el && el !== document.documentElement) {
            const cs = getComputedStyle(el)
            if (cs.transform !== 'none' || (cs.filter !== 'none' && cs.filter !== '')) bad.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 30)} ${cs.transform} ${cs.filter}`)
            el = el.parentElement
          }
          return bad
        }, id)
        expect(trapped, `${id} ${width}px: ancestors with transform or filter`).toEqual([])
      }
    }
  })
})

test.describe('chart fullscreen', () => {
  test('Path fan: Fullscreen covers the viewport, the plot is visible, Esc restores', async ({ page }) => {
    test.setTimeout(150_000)
    const sim = await simulateWithResults(page, 'light')
    const card = sim.locator('section[aria-label="Path fan"], section:has(h3:text-is("Path fan"))').first()
    await card.scrollIntoViewIfNeeded()
    await card.getByRole('button', { name: 'Fullscreen' }).click()
    const full = page.locator('section[data-fullscreen]')
    await expect(full).toHaveCount(1)
    await page.waitForTimeout(800)
    const vp = page.viewportSize()!
    const b = (await full.boundingBox())!
    expect(b.width, 'width').toBeGreaterThanOrEqual(vp.width * 0.95)
    expect(b.height, 'height').toBeGreaterThanOrEqual(vp.height * 0.95)
    const plot = full.locator('.js-plotly-plot').first()
    await expect(plot).toBeVisible()
    const pb = (await plot.boundingBox())!
    expect(pb.height, 'plot height').toBeGreaterThan(vp.height * 0.5)
    await page.keyboard.press('Escape')
    await expect(page.locator('section[data-fullscreen]')).toHaveCount(0)
    await expect(card.getByRole('button', { name: 'Fullscreen' })).toBeVisible()
  })
})

// ---- Real-pixel contrast on glass (Wave 9 fix round 5) ----

interface TextBox { text: string; x: number; y: number; w: number; h: number; color: [number, number, number, number]; size: number }

/**
 * Measures the WCAG contrast of every visible text box against the REAL pixels behind it: collect the boxes, make all
 * text transparent, screenshot, then take the lightest and darkest background luminance under each box and compare it
 * with the text colour. Returns the worst (lowest) ratio per box.
 */
async function measureTextContrast(page: Page) {
  const boxes: TextBox[] = await page.evaluate(() => {
    const out: TextBox[] = []
    // Computed colours can come back as color(srgb ...) or color-mix(...) (Tailwind alpha utilities): let a canvas normalise them to rgba.
    const cc = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    const rgba = (css: string): number[] => {
      cc.clearRect(0, 0, 1, 1)
      cc.fillStyle = '#000'
      cc.fillStyle = css
      cc.fillRect(0, 0, 1, 1)
      const d = cc.getImageData(0, 0, 1, 1).data
      return [d[0], d[1], d[2], d[3] / 255]
    }
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    let n: Node | null
    while ((n = w.nextNode())) {
      const t = (n.nodeValue ?? '').trim()
      const el = n.parentElement
      if (!t || !el || el.closest('script,style,noscript,canvas,[aria-hidden="true"],[hidden],[inert],[role="tooltip"],option,select')) continue
      const cs = getComputedStyle(el)
      if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue
      if (el.closest('.js-plotly-plot')) continue
      if (el.closest('.sr-only') || cs.backgroundClip === 'text') continue // screen-reader-only text, and any background-clip text (none is left in the design system)
      const range = document.createRange()
      range.selectNodeContents(n)
      const m = rgba(cs.color)
      for (const r of Array.from(range.getClientRects())) {
        // one box per rendered line, so a wrapped paragraph is not measured over its empty margins
        const x0 = Math.max(0, r.left), y0 = Math.max(0, r.top)
        const x1 = Math.min(window.innerWidth, r.right), y1 = Math.min(window.innerHeight, r.bottom)
        if (x1 - x0 < 6 || y1 - y0 < 6) continue
        out.push({ text: t.slice(0, 40), x: x0, y: y0, w: x1 - x0, h: y1 - y0, color: [m[0], m[1], m[2], m[3] ?? 1], size: parseFloat(cs.fontSize) })
      }
    }
    return out
  })
  await page.addStyleTag({ content: '*{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important}svg{opacity:0!important}' })
  await page.waitForTimeout(150)
  const shot = (await page.screenshot()).toString('base64')
  const probe = await page.context().newPage()
  try {
    const res = await probe.evaluate(
      async ({ shot, boxes, dpr }) => {
        const img = new Image()
        img.src = 'data:image/png;base64,' + shot
        await img.decode()
        const c = document.createElement('canvas')
        c.width = img.width
        c.height = img.height
        const g = c.getContext('2d', { willReadFrequently: true })!
        g.drawImage(img, 0, 0)
        const lin = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))
        const L = (r: number, g2: number, b: number) => 0.2126 * lin(r) + 0.7152 * lin(g2) + 0.0722 * lin(b)
        return boxes.map((b) => {
          const d = g.getImageData(Math.floor(b.x * dpr), Math.floor(b.y * dpr), Math.max(1, Math.floor(b.w * dpr)), Math.max(1, Math.floor(b.h * dpr))).data
          let lo = 2, hi = -1, loRGB = [0, 0, 0], hiRGB = [0, 0, 0]
          for (let i = 0; i < d.length; i += 4) {
            const l = L(d[i], d[i + 1], d[i + 2])
            if (l < lo) { lo = l; loRGB = [d[i], d[i + 1], d[i + 2]] }
            if (l > hi) { hi = l; hiRGB = [d[i], d[i + 1], d[i + 2]] }
          }
          const ratio = (a: number, bb: number) => (Math.max(a, bb) + 0.05) / (Math.min(a, bb) + 0.05)
          const worst = [loRGB, hiRGB].map((bg) => {
            const a = b.color[3]
            const mix = [0, 1, 2].map((k) => b.color[k] * a + bg[k] * (1 - a))
            return ratio(L(mix[0], mix[1], mix[2]), L(bg[0], bg[1], bg[2]))
          })
          return { text: b.text, size: b.size, ratio: Math.min(...worst) }
        })
      },
      { shot, boxes, dpr: 1 },
    )
    return res
  } finally {
    await probe.close()
  }
}

test.describe('real-pixel text contrast on glass (1440x900, animations off for a stable backdrop)', () => {
  const PAGES: ViewId[] = ['home', 'simulate', 'forecast', 'history']
  for (const theme of ['dark', 'light'] as const) {
    for (const id of PAGES) {
      test(`${id} / ${theme}: every text box is at least 4.5:1 against its worst background pixel`, async ({ page }) => {
        test.setTimeout(120_000)
        await backendReady(page)
        await setTheme(page, theme)
        await page.setViewportSize({ width: 1440, height: HEIGHT })
        await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme })
        await page.goto(`/#/${id}`)
        await expect(page.locator(`[data-view="${id}"] h1`).first()).toBeVisible()
        await page.waitForTimeout(1500)
        const res = await measureTextContrast(page)
        const bad = res.filter((r) => r.ratio < (r.size >= 24 ? 3 : 4.5)).sort((a, b) => a.ratio - b.ratio)
        const min = res.reduce((m, r) => Math.min(m, r.ratio), 99)
        console.log(`[contrast] ${id}/${theme}: ${res.length} boxes, min ${min.toFixed(2)}`)
        expect(bad.slice(0, 8).map((r) => `${r.ratio.toFixed(2)} "${r.text}"`), 'low-contrast text').toEqual([])
      })
    }
  }
})

// ---- Design system 1.8: the token pairs, computed in the live page in both themes ----

/**
 * [foreground token, background token, light ratio, dark ratio, needed ratio]. Wave 14c: the documented ratios are re measured
 * for the Wave 14 base (harbor) palette (measured 2026-12-08 in this spec's own computation, 2 dp); every WCAG requirement in the
 * last column is unchanged and still enforced. The docs/design-system.md section 1.8 table still lists the Wave 13 numbers.
 */
// Wave 14e: re-measured from the live page after the Observatory tokens (docs/design-system.md 1.8 still lists older values; the requirement column is unchanged).
const PAIRS_1_8: [string, string, number, number, number][] = [
  ['--text-1', '--bg', 15.27, 16.39, 4.5],
  ['--text-1', '--surface', 16.51, 15.64, 4.5],
  ['--text-2', '--surface', 9.72, 9.87, 4.5],
  ['--text-2', '--surface-2', 8.29, 8.73, 4.5],
  ['--text-3', '--bg', 6.17, 6.34, 4.5],
  ['--text-3', '--surface', 6.67, 6.05, 4.5],
  ['--text-3', '--surface-2', 5.68, 5.35, 4.5],
  ['--accent', '--surface', 5.86, 6.8, 4.5],
  ['--accent', '--bg', 5.42, 7.13, 4.5],
  ['--accent', '--accent-soft', 4.97, 5.69, 4.5],
  ['--on-accent', '--accent', 6.27, 6.84, 4.5],
  ['--on-accent', '--accent-hover', 8.83, 8.88, 4.5],
  ['--gain', '--surface', 5.01, 7.35, 4.5],
  ['--gain', '--bg', 4.63, 7.71, 4.5],
  ['--loss', '--surface', 5.68, 5.59, 4.5],
  ['--loss', '--bg', 5.26, 5.86, 4.5],
  ['--warning', '--surface', 5.41, 9.61, 4.5],
  ['--warning', '--bg', 5, 10.07, 4.5],
  ['--gain', '--gain-soft', 4.52, 6.53, 4.5],
  ['--loss', '--loss-soft', 4.97, 5.17, 4.5],
  ['--warning', '--warning-soft', 4.92, 8.2, 4.5],
  ['--control-border', '--surface', 3.91, 4.14, 3],
  ['--control-border', '--bg', 3.61, 4.34, 3],
  ['--accent', '--surface', 5.86, 6.8, 3],
  ['--c2', '--surface', 5.55, 6.95, 3],
  ['--c5', '--surface', 4.98, 8.41, 3],
  ['--c7', '--surface', 4.8, 9.55, 3],
  ['--c8', '--surface', 6.67, 6.05, 3],
]

test.describe('design system 1.8: measured token contrast in the live page', () => {
  for (const theme of ['dark', 'light'] as const) {
    test(`${theme}: every pair in section 1.8 matches its documented ratio and its requirement`, async ({ page }) => {
      await setTheme(page, theme)
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
      await page.goto('/#/home')
      await expect(page.locator('[data-view="home"] h1').first()).toBeVisible()
      expect(await page.locator('html').getAttribute('data-theme')).toBe(theme)
      const ratios = await page.evaluate((pairs) => {
        const cc = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
        const rgb = (v: string): number[] => {
          cc.clearRect(0, 0, 1, 1)
          cc.fillStyle = '#000'
          cc.fillStyle = v
          cc.fillRect(0, 0, 1, 1)
          return Array.from(cc.getImageData(0, 0, 1, 1).data.slice(0, 3))
        }
        const lin = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))
        const lum = ([r, g, b]: number[]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
        const css = getComputedStyle(document.documentElement)
        return pairs.map(([fg, bg]) => {
          const a = lum(rgb(css.getPropertyValue(fg).trim()))
          const b = lum(rgb(css.getPropertyValue(bg).trim()))
          return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
        })
      }, PAIRS_1_8.map(([fg, bg]) => [fg, bg]))
      PAIRS_1_8.forEach(([fg, bg, light, dark, need], i) => {
        const doc = theme === 'light' ? light : dark
        expect(ratios[i], `${fg} on ${bg} must be at least ${need}`).toBeGreaterThanOrEqual(need)
        expect(ratios[i], `${fg} on ${bg} should match the documented ${doc}`).toBeCloseTo(doc, 1)
      })
    })
  }
})
