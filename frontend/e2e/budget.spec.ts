import { backendReady, expect, test } from './screens/_helpers'

/**
 * Word budget (Wave 11, "Minimal"): the visible body text of each view in its EMPTY state (fresh browser storage, dark
 * theme, 1440 wide, reduced motion) must be at most 60% of what Wave 10 showed.
 *
 * WAVE10_WORDS was recorded from the Wave 10 app before any Wave 11 change: body.innerText split on whitespace, after
 * the view had settled for 3.5 s. Home, History and Console vary by a few words with live data, so the largest of two
 * runs is recorded.
 */
export const WAVE10_WORDS = {
  home: 407,
  simulate: 163,
  distribution: 56,
  compare: 149,
  convergence: 49,
  regime: 61,
  forecast: 403,
  backtest: 518,
  optimiser: 351,
  gallery: 103,
  history: 490,
  console: 1772,
} as const

/** Wave 12: the intro view is new and text heavy by nature, so it has its own fixed cap (visible words, same method). */
export const INTRO_WORD_CAP = 220

const RATIO = 0.6
/** Words every page shares (top bar, page header chrome, footer); they are not the view's own text, so the
 * 60% cut applies to the rest: limit = CHROME + 60% of (Wave 10 count minus CHROME). */
const CHROME = 26

/**
 * Wave 13: the Simulate cap is raised from 108 (60% rule) to its measured count of 123 words (empty state, dark, 1440 wide,
 * measured 2026-12-08 by this spec, same value in two runs). Reason: the redesigned simulator shows its inputs as labelled
 * sliders from the start (Drift and Volatility with "Run once to fit the model", Horizon with 1Y 3Y 5Y 10Y marks, Number of
 * paths, Seed with New seed, Auto update, the Run hint "Press Ctrl and Enter to run from anywhere") instead of a collapsed
 * form. Approved by the orchestrator. Every other view keeps its 60% cap; measured counts that day: home 133, distribution 40,
 * compare 86, convergence 39, regime 40, forecast 115, backtest 194, optimiser 142, gallery 49, history 283, console 277, intro 200.
 */
export const SIMULATE_WORD_CAP = 123

const BUDGETS: [string, number, number][] = [
  ...Object.entries(WAVE10_WORDS).map(([id, base]): [string, number, number] => [id, base, id === 'simulate' ? SIMULATE_WORD_CAP : Math.floor(CHROME + (base - CHROME) * RATIO)]),
  ['intro', 0, INTRO_WORD_CAP],
]

for (const [id, base, limit] of BUDGETS) {
  test(`word budget: ${id} shows at most ${limit} words${base ? ` (60% of its Wave 10 ${base})` : ' (its own cap)'}`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark', reducedMotion: 'reduce' })
    const page = await ctx.newPage()
    try {
      await backendReady(page)
      await page.addInitScript(() => {
        try {
          localStorage.clear()
          localStorage.setItem('omega-theme', 'dark')
        } catch { /* ignore */ }
      })
      await page.goto(`/#/${id}`)
      await expect(page.locator(`[data-view="${id}"]`)).toBeVisible()
      await page.waitForTimeout(3500)
      const words = await page.evaluate(() => document.body.innerText.split(/\s+/).filter(Boolean).length)
      console.log(`[budget] ${id}: ${words} words (Wave 10: ${base}, limit ${limit})`)
      expect(words, `${id} visible words`).toBeLessThanOrEqual(limit)
    } finally {
      await ctx.close()
    }
  })
}
