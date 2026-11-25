import {
  Activity, Anchor, ChartCandlestick, Combine, Dices, FlaskConical, Flame, Footprints, Gauge, Layers, RefreshCw, Rocket,
  Scissors, Shuffle, Sparkles, Target, TrendingUp, Waves, Zap, type LucideIcon,
} from 'lucide-react'

/** Presentation data for the strategy and mode pickers. The catalogue itself (names, params) comes from the API. */
export interface StrategyMeta {
  icon: LucideIcon
  /** One plain-English line. */
  blurb: string
}

export const STRATEGY_META: Record<string, StrategyMeta> = {
  buy_hold: { icon: Anchor, blurb: 'Buy once and never trade. The baseline every other idea has to beat.' },
  sma_cross: { icon: TrendingUp, blurb: 'Hold when the fast moving average is above the slow one, otherwise stay in cash.' },
  ema_cross: { icon: Activity, blurb: 'Like the SMA cross but reacts faster, because recent prices count more.' },
  rsi_mr: { icon: Gauge, blurb: 'Bet on a bounce after a sharp fall (and a drop after a sharp rise).' },
  bollinger: { icon: Waves, blurb: 'Trade when the price breaks out of, or snaps back into, its volatility band.' },
  momentum_12_1: { icon: Rocket, blurb: 'Hold what rose over the past year, skipping the most recent month.' },
  vol_target: { icon: Target, blurb: 'Always invested, but sized down when the market gets choppy.' },
  mc_signal: { icon: Dices, blurb: 'Simulate the next weeks and trade only when the odds of a gain look good enough.' },
}
export const FALLBACK_STRATEGY_META: StrategyMeta = { icon: Sparkles, blurb: 'A strategy from the catalogue.' }
export const strategyMeta = (name: string): StrategyMeta => STRATEGY_META[name] ?? FALLBACK_STRATEGY_META

export interface ModeMeta {
  icon: LucideIcon
  /** Short plain-English name for the card. */
  title: string
  blurb: string
  group: ModeGroupId
}
export type ModeGroupId = 'oos' | 'sim' | 'sig' | 'plain'

export const MODE_GROUPS: { id: ModeGroupId; title: string; blurb: string; icon: LucideIcon }[] = [
  { id: 'oos', title: 'Out-of-sample tests', blurb: 'Judge the strategy only on data it was never tuned on.', icon: Footprints },
  { id: 'sim', title: 'Simulated paths', blurb: 'Replay the strategy on thousands of synthetic futures.', icon: Dices },
  { id: 'sig', title: 'Significance and stress', blurb: 'Is the edge real, and does it survive a crash?', icon: Flame },
  { id: 'plain', title: 'Single run', blurb: 'One plain pass over the history.', icon: Zap },
]

export const MODE_META: Record<string, ModeMeta> = {
  split: { icon: Scissors, title: 'Train / test split', blurb: 'Tune on the first part, test on the rest. Quick, but one lucky split proves nothing.', group: 'oos' },
  walk_forward: { icon: Footprints, title: 'Walk-forward', blurb: 'Re-tune on a rolling window, then trade the next block. The honest default.', group: 'oos' },
  purged_kfold: { icon: Layers, title: 'Purged k-fold', blurb: 'Cross-validation with a gap so the training data cannot leak into the test.', group: 'oos' },
  cpcv: { icon: Combine, title: 'CPCV', blurb: 'Many purged train/test combinations: a Sharpe distribution and the odds of overfitting (PBO).', group: 'oos' },
  mc_paths: { icon: Dices, title: 'Monte Carlo paths', blurb: 'Fit a price model and run the strategy on synthetic paths: equity bands, ruin and drawdown odds.', group: 'sim' },
  trade_bootstrap: { icon: RefreshCw, title: 'Bootstrap', blurb: 'Resample your own trades or return blocks to see how lucky the result was.', group: 'sim' },
  permutation: { icon: Shuffle, title: 'Permutation test', blurb: 'Shuffle the market returns to build a no-skill benchmark and a p-value for the edge.', group: 'sig' },
  stress: { icon: Flame, title: 'Stress windows', blurb: 'Replay named crashes (2008, COVID, ...) and compare with the benchmark.', group: 'sig' },
  event: { icon: Zap, title: 'Event engine', blurb: 'A bar-by-bar single run that must match the fast engine. Good for a sanity check.', group: 'plain' },
}
export const FALLBACK_MODE_META: ModeMeta = { icon: FlaskConical, title: '', blurb: '', group: 'plain' }
export const modeMeta = (name: string, description = ''): ModeMeta => {
  const m = MODE_META[name]
  return m ?? { ...FALLBACK_MODE_META, title: name, blurb: description }
}

/** Plain-English help for the form controls. */
export const HELP = {
  symbol: 'The ticker to test, for example SPY, BRK-B or BTC/USD. It does not follow the top-bar ticker.',
  start: 'First day of history to use. Blank means ten years back.',
  end: 'Last day of history to use. Blank means today.',
  strategy: 'The trading rule being tested. It decides, bar by bar, whether to hold the asset.',
  mode: 'How the rule is judged. Honest modes only score data the rule was not tuned on.',
  sizing: 'How big each position is. Fixed holds everything; Kelly sizes by estimated edge; vol target shrinks the bet when volatility rises.',
  allowShort: 'Lets the strategy bet on a fall (a short position). Only some strategies can.',
  costs: 'Trading is not free. Every cost below is subtracted from returns, which is what separates a paper edge from a real one.',
  benchmark: 'What to compare against for alpha and beta. auto picks SPY for stocks and BTC/USD for crypto.',
  riskFree: 'The return of a safe asset, used to compute excess returns for Sharpe. 0.04 means 4% a year.',
  nTrials: 'How many other ideas or settings you tried before this one. The deflated Sharpe uses it to penalise cherry-picking.',
  seed: 'Fixes the random numbers so a run can be reproduced exactly.',
} as const

/** Plain-English tooltips for every result metric. */
export const METRIC_HELP = {
  cagr: 'Compound annual growth rate: the steady yearly return that would produce the same total growth.',
  net_return: 'Total return over the whole period after all trading costs.',
  gross_return: 'Total return before trading costs. The gap to net return is what trading fees took.',
  total_costs: 'Share of equity lost to commission, slippage, spread, market impact, borrow and funding.',
  alpha: 'Yearly return that the benchmark does not explain. Positive means the strategy added something beyond the market.',
  beta: 'How strongly the strategy moves with the benchmark. 1 moves in step, 0 is unrelated, negative moves the other way.',
  volatility: 'How much returns bounce around, as a yearly standard deviation. Higher means a bumpier ride.',
  sharpe: 'Return earned per unit of risk (excess return divided by volatility, per year). Around 1 is decent; above 2 is rare and deserves suspicion.',
  sortino: 'Like Sharpe, but only counts downside swings as risk, so big up-moves are not punished.',
  calmar: 'Yearly growth divided by the worst drawdown. Higher means you were paid more for the pain.',
  max_drawdown: 'The deepest peak-to-trough fall of the equity curve: the worst loss an investor would have sat through.',
  max_dd_duration: 'The longest stretch spent below a previous high, in days. How long you would have waited to be made whole.',
  ulcer_index: 'Average depth of drawdowns, weighting deep and long ones heavily. Lower is calmer.',
  skew: 'Whether big moves are mostly gains (positive) or losses (negative). Negative skew means a fatter left tail.',
  kurtosis: 'How heavy the tails are. A normal bell curve is 3; higher means more extreme days than a bell curve would give.',
  trades: 'How many completed round trips (a buy followed by a sell).',
  win_rate: 'Share of trades that made money after costs. A high win rate alone says little: size of wins and losses matters too.',
  profit_factor: 'Total money won divided by total money lost. Above 1 is profitable.',
  expectancy: 'The average net return of one trade. What you expect per trade, on average.',
  turnover: 'How much of the portfolio is traded per year. 1.0 means the whole portfolio is bought or sold once a year. High turnover means high costs.',
  exposure: 'Share of days the strategy held a position. 100% means always invested.',
  psr: 'Probabilistic Sharpe: the chance that the true Sharpe is above zero, given how long the test was and how fat-tailed returns are. Near 95% or more is convincing.',
  dsr: 'Deflated Sharpe: the probability the edge is real after allowing for how many variations were tried. Trying many settings makes a lucky winner likely, and this corrects for it.',
  min_trl: 'Minimum track record length: how many bars of history you need before the Sharpe is statistically distinguishable from zero. If you have fewer bars than this, the result is not yet proven.',
  pbo: 'Probability of backtest overfitting: how often the best in-sample configuration lands in the bottom half out of sample. Below 0.2 is low, above 0.5 means likely overfit.',
  n_obs: 'Number of return bars the metrics are computed from.',
  ruin: 'Share of simulated paths whose drawdown reached the ruin threshold you set.',
} as const

export const N_TRIALS_HELP =
  'n_trials has three meanings. Request: the number you typed, trials tried elsewhere. Logged: distinct configs the trial log holds for this symbol and strategy. DSR count: the larger of the two, which is what the deflated Sharpe uses.'

/** Icon for a candlestick-style chart card (kept here so the view imports one module for presentation). */
export const CANDLE_ICON = ChartCandlestick
