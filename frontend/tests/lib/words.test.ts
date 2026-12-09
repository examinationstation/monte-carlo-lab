/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'
import {
  assetClassName, copulaFamilyName, engineName, fmtDate, fmtDateTime, fmtRange, hasForbiddenDash, methodName, metricName, minus, modeName, modelName,
  objectiveName, paramName, plainWords, runKindName, runStatusName, sizingName, sourceName, strategyName, titleCase,
} from '../../src/lib/words'

const types = readFileSync(resolve(process.cwd(), 'src/api/types.ts'), 'utf8')

/** Every string-literal union in the API types whose property name is `prop`. */
function union(prop: string): string[] {
  const out = new Set<string>()
  for (const m of types.matchAll(new RegExp(`"?${prop}"?\\??:\\s*((?:"[\\w:./ -]+"\\s*\\|\\s*)+"[\\w:./ -]+")`, 'g'))) {
    for (const v of m[1].split('|')) out.add(v.trim().replace(/"/g, ''))
  }
  return [...out]
}

const clean = (s: string) => expect(hasForbiddenDash(s), s).toBe(false)

test('every API enum id maps to a full word name without underscores or hyphens', () => {
  const groups: [string, (id: string) => string][] = [
    ['engine', engineName], ['strategy', strategyName], ['mode', modeName], ['kind', runKindName], ['status', runStatusName],
    ['source', sourceName], ['sizing', sizingName], ['method', methodName], ['objective', objectiveName],
    ['asset_class', assetClassName], ['copula_family', copulaFamilyName],
  ]
  for (const [prop, fn] of groups) {
    const ids = union(prop)
    expect(ids.length, `${prop} ids found in the API types`).toBeGreaterThan(1)
    for (const id of ids) {
      const n = fn(id)
      clean(n)
      expect(n.length).toBeGreaterThan(0)
      if (/[_-]/.test(id)) expect(n, `${prop}:${id} must not be echoed raw`).not.toBe(id)
    }
  }
})

test('engines, models, metrics and parameters named in the app have hand written names', () => {
  expect(engineName('gbm')).toBe('Geometric Brownian Motion')
  expect(engineName('merton')).toBe('Merton Jump Diffusion')
  expect(engineName('bootstrap_block')).toBe('Block Bootstrap')
  expect(strategyName('sma_cross')).toBe('Moving Average Crossover')
  expect(strategyName('rsi_mr')).toBe('Relative Strength Mean Reversion')
  expect(strategyName('momentum_12_1')).toBe('Twelve Month Momentum')
  expect(modeName('walk_forward')).toBe('Walk Forward')
  expect(modeName('purged_kfold')).toBe('Purged Cross Validation')
  expect(metricName('deflated_sharpe')).toBe('Deflated Sharpe Ratio')
  expect(metricName('p_up')).toBe('Chance of a Gain')
  expect(modelName('random_walk')).toBe('Random Walk')
  expect(modelName('mc:gbm')).toBe('Monte Carlo Geometric Brownian Motion')
  expect(paramName('adj_close')).toBe('Adjusted Close')
  for (const id of ['random_walk', 'drift', 'hist_mean', 'arima', 'ets', 'bayes_drift', 'garch_vol', 'hybrid_mc', 'quantile_reg', 'lightgbm', 'random_forest', 'lstm', 'gru', 'tft_lite', 'ensemble', 'mc:bootstrap_iid', 'mc:gjr_garch']) clean(modelName(id))
  for (const id of ['cagr', 'max_dd_duration', 'psr', 'dsr', 'pbo', 'min_trl', 'dm_pvalue', 'coverage90', 'winkler90', 'ulcer_index']) clean(metricName(id))
  for (const id of ['mu', 'mu_j', 'sigma_j', 'transition_matrix', 'block_length', 'n_trials', 'target_vol', 'num_std']) clean(paramName(id))
})

test('unknown ids fall back to plain words (no underscore, no hyphen)', () => {
  expect(engineName('brand_new_engine')).toBe('Brand New Engine')
  expect(metricName('some-new-metric')).toBe('Some New Metric')
  expect(paramName('x_y')).toBe('X Y')
  expect(titleCase('walk_forward')).toBe('Walk Forward')
})

test('plainWords: underscores, hyphens, dashes and ISO dates', () => {
  expect(plainWords('walk_forward')).toBe('Walk forward')
  expect(plainWords('out-of-sample test')).toBe('out of sample test')
  expect(plainWords('adj_close')).toBe('Adj close')
  expect(plainWords('a - b')).toBe('a, b')
  expect(plainWords('a – b')).toBe('a, b')
  expect(plainWords('slow—fast')).toBe('slow, fast')
  expect(plainWords('$618.12 – $951.96')).toBe('$618.12 to $951.96')
  expect(plainWords('data through 2026-11-25')).toBe('data through 25 November 2026')
  expect(plainWords('saved 2026-03-04T14:03:00Z')).toBe('saved 4 March 2026')
  expect(plainWords('momentum-12-1')).toBe('Momentum 12 1')
  expect(plainWords('the loss was -4.2% today')).toBe('the loss was −4.2% today')
  expect(plainWords('')).toBe('')
  expect(plainWords(null)).toBe('')
})

test('plainWords keeps tickers and numbers', () => {
  expect(plainWords('BRK-B vs BTC-USD')).toBe('BRK-B vs BTC-USD')
  expect(plainWords('Berkshire BRK.B walk_forward')).toBe('Berkshire BRK.B walk forward')
  expect(plainWords('1,234.56 and 0.05')).toBe('1,234.56 and 0.05')
  expect(plainWords('SPY and AAPL')).toBe('SPY and AAPL')
})

test('hasForbiddenDash flags the four forbidden shapes and allows tickers', () => {
  expect(hasForbiddenDash('walk_forward')).toBe(true)
  expect(hasForbiddenDash('walk-forward')).toBe(true)
  expect(hasForbiddenDash('a – b')).toBe(true)
  expect(hasForbiddenDash('a — b')).toBe(true)
  expect(hasForbiddenDash('a - b')).toBe(true)
  expect(hasForbiddenDash('2026-11-25')).toBe(true)
  expect(hasForbiddenDash('BRK-B and BTC-USD and BRK.B')).toBe(false)
  expect(hasForbiddenDash('A true minus −4.2% and 25 November 2026')).toBe(false)
  expect(hasForbiddenDash('Value at Risk')).toBe(false)
})

test('fmtDate, fmtRange and fmtDateTime use long dates, never ISO', () => {
  expect(fmtDate('2026-11-25')).toBe('25 November 2026')
  expect(fmtDate('2026-11-25', 'short')).toBe('25 Nov 2026')
  expect(fmtDate('2026-01-01')).toBe('1 January 2026') // no time zone shift, no leading zero
  expect(fmtDate(new Date(2024, 1, 29))).toBe('29 February 2024')
  expect(fmtDate('nonsense')).toBe('nonsense')
  expect(fmtDate(null)).toBe('Not available')
  expect(fmtRange('2026-01-02', '2026-11-25', 'short')).toBe('2 Jan 2026 to 25 Nov 2026')
  expect(fmtDateTime(new Date(2026, 10, 25, 9, 5))).toBe('25 November 2026 at 09:05')
  clean(fmtDateTime(new Date(2026, 10, 25, 9, 5)))
})

test('minus uses the true minus sign U+2212', () => {
  expect(minus(-4.5)).toBe('−4.5')
  expect(minus('-12.3%')).toBe('−12.3%')
  expect(minus('$-5.00')).toBe('$−5.00')
  expect(minus('(-5)')).toBe('(−5)')
  expect(minus('5.5')).toBe('5.5')
  expect(minus(NaN)).toBe('Not available')
  expect(minus('-4').charCodeAt(0)).toBe(0x2212)
})

test('expandAbbreviations spells out whole-word jargon only', async () => {
  const { expandAbbreviations } = await import('../../src/lib/words')
  expect(expandAbbreviations('DSR/PBO and CVaR beat VaR; ODSR stays')).toBe(
    'Deflated Sharpe Ratio/Probability of Backtest Overfitting and Expected shortfall beat Value at risk; ODSR stays',
  )
})
