import { Activity, AudioWaveform, Blocks, Dices, GitBranch, Link2, Network, Shuffle, Waves, Zap, type LucideIcon } from 'lucide-react'

/** Plain-English presentation data for the engine catalogue (the API supplies availability and capabilities). */
export type EngineFamily = 'Diffusion' | 'Jumps' | 'Stochastic volatility' | 'GARCH' | 'Resampling' | 'Regimes' | 'Multi-asset' | 'Fat tails'

export interface EngineMeta {
  family: EngineFamily
  icon: LucideIcon
  /** One plain sentence: what the model assumes. */
  plain: string
}

export const ENGINE_META: Record<string, EngineMeta> = {
  gbm: { family: 'Diffusion', icon: Activity, plain: 'The classic model: steady drift plus random noise of constant size. Fast, simple, and the baseline to compare others against.' },
  merton: { family: 'Jumps', icon: Zap, plain: 'Smooth noise plus occasional sudden jumps, like earnings gaps or news shocks.' },
  heston: { family: 'Stochastic volatility', icon: Waves, plain: 'Volatility itself wanders and mean-reverts, so calm and stormy stretches appear.' },
  garch: { family: 'GARCH', icon: AudioWaveform, plain: 'Big moves tend to follow big moves: volatility clusters, with fat-tailed shocks.' },
  gjr_garch: { family: 'GARCH', icon: AudioWaveform, plain: 'Like GARCH, but falls raise volatility more than rises (the leverage effect).' },
  egarch: { family: 'GARCH', icon: AudioWaveform, plain: 'GARCH written on log-variance, so volatility can never go negative and reacts asymmetrically.' },
  bootstrap_iid: { family: 'Resampling', icon: Shuffle, plain: 'Re-draws real past daily returns at random. No distribution assumed, but no memory either.' },
  bootstrap_block: { family: 'Resampling', icon: Blocks, plain: 'Re-draws runs of real past returns, keeping short-term streaks and volatility clusters.' },
  fhs: { family: 'Resampling', icon: GitBranch, plain: 'Re-draws real shocks after removing volatility clustering, then puts the clustering back.' },
  hmm: { family: 'Regimes', icon: Network, plain: 'The market hops between hidden calm and stormy states, each with its own drift and volatility.' },
  copula: { family: 'Multi-asset', icon: Link2, plain: 'Simulates several assets together, keeping how they move with each other (including joint crashes).' },
  vg: { family: 'Fat tails', icon: Dices, plain: 'Variance Gamma: returns with fatter tails and skew than a normal distribution.' },
  nig: { family: 'Fat tails', icon: Dices, plain: 'Normal Inverse Gaussian: flexible skew and heavy tails, often a good fit to daily returns.' },
}

const FALLBACK: EngineMeta = { family: 'Diffusion', icon: Activity, plain: '' }
export const engineMeta = (name: string): EngineMeta => ENGINE_META[name] ?? FALLBACK

export type ParamGroup = 'Drift and volatility' | 'Jumps' | 'Variance dynamics' | 'Volatility clustering' | 'Tail shape' | 'Resampling' | 'Regimes' | 'Multi-asset' | 'Other'

export interface ParamInfo {
  /** Friendly name shown as a hint; the raw key stays the field label (tests, API and docs use it). */
  title: string
  help: string
  group: ParamGroup
}

/** Plain-English notes for the fitted parameters. Unknown keys fall into "Other" with no note. */
export const PARAM_INFO: Record<string, ParamInfo> = {
  mu: { title: 'Daily drift', help: 'Average daily growth rate of the price (arithmetic). Multiply by 252 for a rough yearly figure.', group: 'Drift and volatility' },
  sigma: { title: 'Daily volatility', help: 'Typical size of a daily move (standard deviation of daily returns). Multiply by the square root of 252 for the yearly figure.', group: 'Drift and volatility' },
  lam: { title: 'Jump frequency', help: 'Average number of jumps per day.', group: 'Jumps' },
  mu_j: { title: 'Mean jump size', help: 'Average size of a jump (log return). Negative means jumps are usually drops.', group: 'Jumps' },
  sigma_j: { title: 'Jump size spread', help: 'How much jump sizes vary from one jump to the next.', group: 'Jumps' },
  kappa: { title: 'Mean-reversion speed', help: 'How quickly volatility is pulled back to its long-run level. Higher means calm and storms fade faster.', group: 'Variance dynamics' },
  theta: { title: 'Long-run variance', help: 'The level that variance drifts back to over time (variance, not volatility).', group: 'Variance dynamics' },
  xi: { title: 'Volatility of volatility', help: 'How violently the variance itself moves around.', group: 'Variance dynamics' },
  rho: { title: 'Price-vol correlation', help: 'Correlation between price moves and volatility moves. Usually negative: volatility rises when prices fall.', group: 'Variance dynamics' },
  v0: { title: 'Starting variance', help: 'Variance at the start of the simulation (today).', group: 'Variance dynamics' },
  omega: { title: 'Variance floor', help: 'The constant baseline term in the variance equation.', group: 'Volatility clustering' },
  alpha: { title: 'Shock reaction', help: 'How strongly yesterday\'s surprise feeds into today\'s variance.', group: 'Volatility clustering' },
  beta: { title: 'Persistence', help: 'How much of yesterday\'s variance carries over. Close to 1 means volatility is slow to calm down.', group: 'Volatility clustering' },
  gamma: { title: 'Asymmetry', help: 'Extra reaction to negative shocks (the leverage effect).', group: 'Volatility clustering' },
  nu: { title: 'Tail thickness', help: 'Degrees of freedom of the Student-t shocks. Lower means fatter tails; above about 30 is close to normal.', group: 'Tail shape' },
  delta: { title: 'Scale', help: 'Scale parameter of the NIG distribution (overall width of the moves).', group: 'Tail shape' },
  mu_adjust: { title: 'Drift adjustment', help: 'Shift applied to the resampled returns so the average drift matches the target.', group: 'Resampling' },
  window: { title: 'History window', help: 'How many of the most recent daily returns are used for resampling.', group: 'Resampling' },
  block_length: { title: 'Average block length', help: 'Mean number of consecutive days copied at once. Longer blocks keep more of the streak structure.', group: 'Resampling' },
  means: { title: 'Mean per regime', help: 'Average daily return in each hidden state.', group: 'Regimes' },
  vols: { title: 'Volatility per regime', help: 'Daily volatility in each hidden state.', group: 'Regimes' },
  transition_matrix: { title: 'Switching odds', help: 'Probability of moving from each state (row) to each state (column) from one day to the next.', group: 'Regimes' },
  correlation: { title: 'Asset correlations', help: 'How the assets move together (fitted from history).', group: 'Multi-asset' },
  df: { title: 'Tail dependence', help: 'Degrees of freedom of the Student-t copula. Lower means assets crash together more often.', group: 'Multi-asset' },
  family: { title: 'Copula family', help: 'Gaussian or Student-t dependence.', group: 'Multi-asset' },
  weights: { title: 'Portfolio weights', help: 'Share of the portfolio in each asset.', group: 'Multi-asset' },
}

/** Display order of the groups. */
export const PARAM_GROUP_ORDER: ParamGroup[] = [
  'Drift and volatility', 'Jumps', 'Variance dynamics', 'Volatility clustering', 'Tail shape', 'Resampling', 'Regimes', 'Multi-asset', 'Other',
]

/** Group parameter keys for display, keeping the API order inside a group and dropping empty groups. */
export function groupParams(keys: string[], engine?: string): { group: ParamGroup; keys: string[] }[] {
  return PARAM_GROUP_ORDER.map((group) => ({ group, keys: keys.filter((k) => paramGroup(k, engine) === group) })).filter((g) => g.keys.length > 0)
}

/** Plain-English note for a key, with the engine-specific cases handled. */
export function paramInfo(key: string, engine?: string): ParamInfo | undefined {
  if (engine === 'vg') {
    if (key === 'theta') return { title: 'Skew', help: 'Drift of the Variance Gamma time change; positive skews returns up, negative skews them down.', group: 'Tail shape' }
    if (key === 'nu') return { title: 'Tail thickness', help: 'Variance of the Gamma time change. Higher means fatter tails.', group: 'Tail shape' }
  }
  if (engine === 'nig') {
    if (key === 'alpha') return { title: 'Tail heaviness', help: 'Controls how heavy the tails are. Lower means fatter tails.', group: 'Tail shape' }
    if (key === 'beta') return { title: 'Skew', help: 'Asymmetry of the NIG distribution; positive skews returns up.', group: 'Tail shape' }
  }
  if (engine === 'merton' && key === 'mu') return { title: 'Daily drift (diffusion part)', help: PARAM_INFO.mu.help, group: 'Drift and volatility' }
  return PARAM_INFO[key]
}

/** Group for a key, honouring engine-specific cases (used so NIG's alpha/beta are not shown as GARCH terms). */
export function paramGroup(key: string, engine?: string): ParamGroup {
  return paramInfo(key, engine)?.group ?? 'Other'
}
