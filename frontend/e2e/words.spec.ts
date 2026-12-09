import type { Locator, Page } from '@playwright/test'
import { backendReady, expect, test } from './screens/_helpers'

/**
 * The words rule (Wave 10, a user requirement): NO visible text may contain an underscore, a hyphen between letters or
 * digits, an en or em dash, or a spaced hyphen. Tickers the user typed (BRK-B, BTC-USD, BRK.B) are data and allowed.
 *
 * "Visible text" here means: the page text (innerText), every <option>, tooltips and their help text, the placeholder,
 * aria-label and title attributes, Plotly svg text and the Plotly titles, legend names and hover templates in the
 * figure JSON. Scanned on all 13 views in both themes with every Advanced drawer open, and again after one GBM simulation
 * (the results views draw from it), with the menus, the palette and the help dialog open.
 *
 * The regexes below are a COPY of hasForbiddenDash in src/lib/words.ts (e2e cannot import from src).
 */
const TICKER = /\b[A-Z]{1,5}[-.][A-Z]{1,4}\b/g
const FORBIDDEN = /_|[–—]|\s-\s|[A-Za-z0-9]-[A-Za-z0-9]/
const hasForbiddenDash = (text: string) => FORBIDDEN.test(text.replace(TICKER, ''))

const VIEWS = [
  'home', 'intro', 'simulate', 'distribution', 'compare', 'convergence', 'regime',
  'forecast', 'backtest', 'optimiser', 'gallery', 'history', 'console',
] as const
type ViewId = (typeof VIEWS)[number]

/** Open every collapsed Advanced drawer under `scope` without waiting for ones that do not exist. */
async function openAllAdvanced(scope: Locator) {
  for (let pass = 0; pass < 3; pass++) {
    const toggles = scope.getByRole('button', { name: /^Advanced/ })
    const n = await toggles.count()
    let opened = 0
    for (let i = 0; i < n; i++) {
      const t = toggles.nth(i)
      if ((await t.getAttribute('aria-expanded')) === 'false') {
        await t.click()
        opened++
      }
    }
    if (opened === 0) break
  }
}

interface Hit {
  where: string
  text: string
}

/** Every string on the page that the rule applies to, tagged with where it came from. */
async function collect(page: Page): Promise<{ where: string; text: string }[]> {
  return page.evaluate(() => {
    const out: { where: string; text: string }[] = []
    const push = (where: string, text: string | null | undefined) => {
      if (!text) return
      for (const line of String(text).split(/\n+/)) {
        const t = line.trim()
        if (t) out.push({ where, text: t })
      }
    }
    // 1. page text, as a person reads it
    push('page text', document.body.innerText)
    // 2. every option (a closed select does not show them in innerText)
    document.querySelectorAll('option').forEach((o) => push('option', o.textContent))
    // 3. tooltips and their help text (mounted but hidden until hover or focus)
    document.querySelectorAll('[role="tooltip"]').forEach((o) => push('tooltip', o.textContent))
    // 4. placeholder, aria-label, title attributes
    document.querySelectorAll('[placeholder],[aria-label],[title],[aria-description],[alt]').forEach((el) => {
      for (const a of ['placeholder', 'aria-label', 'title', 'aria-description', 'alt']) {
        const v = el.getAttribute(a)
        if (v) push(a, v)
      }
    })
    // 5. Plotly svg text
    document.querySelectorAll('.js-plotly-plot svg text, .js-plotly-plot svg tspan').forEach((t) => push('plotly svg text', t.textContent))
    // 6. Plotly figure JSON: titles, axis titles, legend names, hover templates, annotations
    document.querySelectorAll<HTMLElement & { data?: any[]; layout?: any }>('.js-plotly-plot').forEach((gd) => {
      const title = (x: any) => (typeof x === 'string' ? x : x?.text)
      const lay = gd.layout ?? {}
      push('plotly layout title', title(lay.title))
      for (const k of Object.keys(lay)) {
        if (/^[xyz]?axis\d*$/.test(k)) push('plotly axis title', title(lay[k]?.title))
        if (k === 'scene') for (const ax of ['xaxis', 'yaxis', 'zaxis']) push('plotly axis title', title(lay.scene?.[ax]?.title))
      }
      for (const a of lay.annotations ?? []) push('plotly annotation', a?.text)
      for (const tr of gd.data ?? []) {
        push('plotly trace name', tr?.name)
        push('plotly hover template', tr?.hovertemplate)
        push('plotly hover text', Array.isArray(tr?.hovertext) ? tr.hovertext.join('\n') : tr?.hovertext)
        if (Array.isArray(tr?.text) && tr.text.every((x: unknown) => typeof x === 'string')) push('plotly text', tr.text.join('\n'))
      }
    })
    return out
  })
}

function offenders(items: { where: string; text: string }[]): Hit[] {
  const seen = new Set<string>()
  const bad: Hit[] = []
  for (const it of items) {
    if (!hasForbiddenDash(it.text)) continue
    const k = `${it.where}|${it.text}`
    if (seen.has(k)) continue
    seen.add(k)
    bad.push({ where: it.where, text: it.text.length > 110 ? `${it.text.slice(0, 110)}...` : it.text })
  }
  return bad
}

const report = (label: string, bad: Hit[]) => {
  if (bad.length) console.log(`[words] ${label}: ${bad.length} offending strings\n${bad.slice(0, 12).map((b) => `   ${b.where}: ${b.text}`).join('\n')}`)
  else console.log(`[words] ${label}: clean`)
}

async function prepare(page: Page, theme: 'dark' | 'light') {
  await backendReady(page)
  await page.addInitScript((t) => {
    try {
      localStorage.setItem('omega-theme', t)
    } catch { /* ignore */ }
  }, theme)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme })
}

async function openAt(page: Page, id: ViewId) {
  await page.goto(`/#/${id}`)
  await expect(page.locator(`[data-view="${id}"]`)).toBeVisible()
  await expect(page.locator(`[data-view="${id}"] h1`).first()).toBeVisible()
  await page.waitForTimeout(1200) // lazy chunks, the Home terrain and the first charts
}

test.describe('no underscores or dashes in visible text (Advanced open, both themes)', () => {
  for (const theme of ['dark', 'light'] as const) {
    for (const id of VIEWS) {
      test(`${id} / ${theme}`, async ({ page }) => {
        test.setTimeout(120_000)
        await prepare(page, theme)
        await openAt(page, id)
        await openAllAdvanced(page.locator(`[data-view="${id}"]`))
        await page.waitForTimeout(300)
        const bad = offenders(await collect(page))
        report(`${id}/${theme}`, bad)
        expect(bad.map((b) => `${b.where}: ${b.text}`), `${id} ${theme}: forbidden underscore, hyphen or dash`).toEqual([])
      })
    }
  }
})

test.describe('after one GBM simulation', () => {
  for (const theme of ['dark', 'light'] as const) {
    test(`results, the views that read them, and the gallery / ${theme}`, async ({ page }) => {
      test.setTimeout(240_000)
      await prepare(page, theme)
      await openAt(page, 'simulate')
      const sim = page.locator('[data-view="simulate"]')
      await openAllAdvanced(sim)
      await sim.getByRole('button', { name: 'Run', exact: true }).click()
      await expect.poll(() => sim.locator('.js-plotly-plot').count(), { timeout: 120_000 }).toBeGreaterThan(0)
      await page.waitForTimeout(2500) // plots finish drawing; the gallery collects in idle time
      const all: Hit[] = []
      for (const id of ['simulate', 'distribution', 'regime', 'convergence', 'home', 'gallery', 'history'] as const) {
        await openAt(page, id)
        await openAllAdvanced(page.locator(`[data-view="${id}"]`))
        const bad = offenders(await collect(page))
        report(`${id}/${theme}/after simulation`, bad)
        all.push(...bad.map((b) => ({ where: `${id} ${b.where}`, text: b.text })))
      }
      expect(all.map((b) => `${b.where}: ${b.text}`), 'forbidden underscore, hyphen or dash after a simulation').toEqual([])
    })
  }
})

test.describe('shell surfaces', () => {
  test('mega menus, the command palette and the keyboard help are clean (both themes)', async ({ page }) => {
    test.setTimeout(120_000)
    const all: Hit[] = []
    for (const theme of ['dark', 'light'] as const) {
      await prepare(page, theme)
      await openAt(page, 'home')
      const nav = page.getByRole('navigation', { name: 'Views' })
      for (const g of ['Simulate', 'Predict', 'Strategy', 'Workspace']) {
        await nav.getByRole('button', { name: g, exact: true }).click()
        await expect(page.getByTestId('mega-menu')).toBeVisible()
        all.push(...offenders(await collect(page)).map((b) => ({ where: `menu ${g} ${theme} ${b.where}`, text: b.text })))
        await page.keyboard.press('Escape')
      }
      // Wave 14: Ctrl+K focuses the merged Search symbol field (scan its open list), whose "All commands" row opens the palette dialog.
      await page.keyboard.press('Control+k')
      await page.getByRole('combobox', { name: 'Search symbol' }).fill('sim')
      const list = page.getByRole('listbox', { name: 'Symbol and command suggestions' })
      await expect(list).toBeVisible()
      all.push(...offenders(await collect(page)).map((b) => ({ where: `command field ${theme} ${b.where}`, text: b.text })))
      await list.getByRole('option', { name: /All commands/i }).click()
      await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible()
      all.push(...offenders(await collect(page)).map((b) => ({ where: `palette ${theme} ${b.where}`, text: b.text })))
      await page.keyboard.press('Escape')
      await page.locator('body').click({ position: { x: 700, y: 5 } })
      await page.keyboard.press('?')
      await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible()
      all.push(...offenders(await collect(page)).map((b) => ({ where: `help ${theme} ${b.where}`, text: b.text })))
      await page.keyboard.press('Escape')
      // the mobile sheet
      await page.setViewportSize({ width: 375, height: 812 })
      await page.getByRole('button', { name: 'Open menu' }).click()
      await expect(page.getByTestId('mobile-sheet')).toBeVisible()
      all.push(...offenders(await collect(page)).map((b) => ({ where: `sheet ${theme} ${b.where}`, text: b.text })))
      await page.keyboard.press('Escape')
    }
    report('shell surfaces', all)
    expect(all.map((b) => `${b.where}: ${b.text}`), 'shell surfaces').toEqual([])
  })
})
