import { expect, test, type Page } from '@playwright/test'

/**
 * Wave 8c layout checks for the "Nebula" shell: every view renders at the four design widths in both
 * themes with no horizontal page scroll and no uncaught page errors; the theme toggle persists; the
 * Ctrl+K palette navigates; the mobile drawer opens and closes; the disclaimer is on every view.
 * Plain @playwright/test on purpose (same reason as edge.spec.ts): only uncaught page errors are asserted.
 */

const VIEWS = [
  'home', 'simulate', 'distribution', 'compare', 'convergence', 'regime',
  'forecast', 'backtest', 'optimiser', 'history', 'console',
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
})
test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page) ?? [], 'uncaught page errors').toEqual([])
})

async function setTheme(page: Page, theme: Theme) {
  await page.addInitScript(([k, v]) => {
    try {
      if (!localStorage.getItem(k)) localStorage.setItem(k, v)
    } catch { /* ignore */ }
  }, [THEME_KEY, theme] as const)
}

async function openAt(page: Page, id: ViewId, width: number) {
  await page.setViewportSize({ width, height: HEIGHT })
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
  // The disclaimer: the global footer is on every view; Home also carries it in the page itself.
  await expect(page.getByText(/not investment advice/i).first(), `${label}: disclaimer`).toBeVisible()
}

test.describe('every view: no horizontal scroll, no page errors (375 and 1440, both themes)', () => {
  test.beforeEach(async ({ page }) => {
    await backendReady(page)
  })
  for (const theme of ['dark', 'light'] as const) {
    for (const id of VIEWS) {
      test(`${id} / ${theme}`, async ({ page }) => {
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
  test('each view shows "not investment advice" inside the page itself, not only in the footer', async ({ page }) => {
    await backendReady(page)
    await page.setViewportSize({ width: 1280, height: HEIGHT })
    await page.goto('/#/home')
    for (const id of VIEWS) {
      await page.evaluate((v) => { location.hash = `/${v}` }, id)
      const v = page.locator(`[data-view="${id}"]`)
      await expect(v).toBeVisible()
      await expect(v.getByText(/not investment advice/i).first(), `${id}: in-view disclaimer`).toBeVisible()
    }
  })
})

test.describe('shell behaviour', () => {
  test('the default view is Home', async ({ page }) => {
    await backendReady(page)
    await page.goto('/')
    await expect(page.locator('[data-view="home"]')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Home', exact: true }).first()).toHaveAttribute('aria-current', 'page')
  })

  test('nav labels are the new ones and old hash routes still work', async ({ page }) => {
    await backendReady(page)
    await page.setViewportSize({ width: 1440, height: HEIGHT })
    await page.goto('/#/home')
    const nav = page.getByRole('navigation', { name: 'Views' })
    for (const name of ['Home', 'Path Fan', 'Engine Compare', 'Forecast Lab', 'Backtest Studio', 'Run History']) {
      await expect(nav.getByRole('link', { name, exact: true })).toBeVisible()
    }
    await nav.getByRole('link', { name: 'Forecast Lab', exact: true }).click()
    await expect(page.locator('[data-view="forecast"]')).toBeVisible()
    expect(new URL(page.url()).hash).toBe('#/forecast')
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

  test('Ctrl+K opens the palette, "forecast" + Enter goes to Forecast Lab, Escape closes it', async ({ page }) => {
    await backendReady(page)
    await page.setViewportSize({ width: 1440, height: HEIGHT })
    await page.goto('/#/home')
    await expect(page.locator('[data-view="home"]')).toBeVisible()
    await page.locator('body').click({ position: { x: 700, y: 5 } })
    await page.keyboard.press('Control+k')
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

    await page.keyboard.press('Control+k')
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    expect(new URL(page.url()).hash).toBe('#/forecast')
  })

  test('at 375 px the nav drawer opens and closes', async ({ page }) => {
    await backendReady(page)
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/#/home')
    await expect(page.locator('[data-view="home"]')).toBeVisible()
    const drawer = page.locator('#app-sidebar')
    await expect(drawer).toHaveAttribute('data-drawer', 'closed')
    await page.getByRole('button', { name: 'Open navigation' }).click()
    await expect(drawer).toHaveAttribute('data-drawer', 'open')
    await expect(drawer.getByRole('link', { name: 'Backtest Studio', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Close navigation' }).click()
    await expect(drawer).toHaveAttribute('data-drawer', 'closed')
    // Opening and choosing a link navigates and closes the drawer.
    await page.getByRole('button', { name: 'Open navigation' }).click()
    await drawer.getByRole('link', { name: 'Run History', exact: true }).click()
    await expect(page.locator('[data-view="history"]')).toBeVisible()
    await expect(drawer).toHaveAttribute('data-drawer', 'closed')
  })
})
