import { Activity, AudioWaveform, Blocks, Dices, GitBranch, Link2, Network, Shuffle, Waves, Zap, type LucideIcon } from 'lucide-react'
import { paramName } from '../../lib/words'

/** Plain-English presentation data for the engine catalogue (the API supplies availability and capabilities). All text is full words. */
export type EngineFamily = 'Diffusion' | 'Jumps' | 'Stochastic volatility' | 'GARCH' | 'Resampling' | 'Regimes' | 'Several assets' | 'Heavy tails'

export interface EngineMeta {
  family: EngineFamily
  icon: LucideIcon
  /** One plain sentence: what the model assumes. */
  plain: string
}

export const ENGINE_META: Record<string, EngineMeta> = {
  gbm: { family: 'Diffusion', icon: Activity, plain: 'The classic model: steady drift plus random noise of constant size. Fast, simple, and the baseline to compare others against.' },
  merton: { family: 'Jumps', icon: Zap, plain: 'Smooth noise plus occasional sudden jumps, like earnings gaps or news shocks.' },
  heston: { family: 'Stochastic volatility', icon: Waves, plain: 'Volatility itself wanders and pulls back to its usual level, so calm and stormy stretches appear.' },
  garch: { family: 'GARCH', icon: AudioWaveform, plain: 'Big moves tend to follow big moves: volatility clusters, and shocks have heavy tails.' },
  gjr_garch: { family: 'GARCH', icon: AudioWaveform, plain: 'Like GARCH, but falls raise volatility more than rises do (the leverage effect).' },
  egarch: { family: 'GARCH', icon: AudioWaveform, plain: 'GARCH written on the logarithm of variance, so volatility can never go negative and reacts unevenly to good and bad news.' },
  bootstrap_iid: { family: 'Resampling', icon: Shuffle, plain: 'Re draws real past daily returns at random. No distribution assumed, but no memory either.' },
  bootstrap_block: { family: 'Resampling', icon: Blocks, plain: 'Re draws runs of real past returns, keeping short term streaks and volatility clusters.' },
  fhs: { family: 'Resampling', icon: GitBranch, plain: 'Re draws real shocks after removing volatility clustering, then puts the clustering back.' },
  hmm: { family: 'Regimes', icon: Network, plain: 'The market hops between hidden calm and stormy states, each with its own drift and volatility.' },
  copula: { family: 'Several assets', icon: Link2, plain: 'Simulates several assets together, keeping how they move with each other (including joint crashes).' },
  vg: { family: 'Heavy tails', icon: Dices, plain: 'Variance Gamma: returns with fatter tails and more skew than a normal distribution.' },
  nig: { family: 'Heavy tails', icon: Dices, plain: 'Normal Inverse Gaussian: flexible skew and heavy tails, often a good fit to daily returns.' },
}

const FALLBACK: EngineMeta = { family: 'Diffusion', icon: Activity, plain: '' }
export const engineMeta = (name: string): EngineMeta => ENGINE_META[name] ?? FALLBACK

export type ParamGroup = 'Drift and volatility' | 'Jumps' | 'Variance dynamics' | 'Volatility clustering' | 'Tail shape' | 'Resampling' | 'Regimes' | 'Several assets' | 'Other'

export interface ParamInfo {
  /** Friendly name shown as a hint under the field. */
  title: string
  help: string
  group: ParamGroup
}

const info = (key: string, help: string, group: ParamGroup): ParamInfo => ({ title: paramName(key), help, group })

/** Plain-English notes for the fitted parameters. Unknown keys fall into "Other" with no note. */
export const PARAM_INFO: Record<string, ParamInfo> = {
  mu: info('mu', 'Average daily growth rate of the price (arithmetic). Multiply by 252 for a rough yearly figure.', 'Drift and volatility'),
  sigma: info('sigma', 'Typical size of a daily move (standard deviation of daily returns). Multiply by the square root of 252 for the yearly figure.', 'Drift and volatility'),
  lam: info('lam', 'Average number of jumps per day.', 'Jumps'),
  mu_j: info('mu_j', 'Average size of a jump (log return). Negative means jumps are usually drops.', 'Jumps'),
  sigma_j: info('sigma_j', 'How much jump sizes vary from one jump to the next.', 'Jumps'),
  kappa: info('kappa', 'How quickly volatility is pulled back to its usual level. Higher means calm and storms fade faster.', 'Variance dynamics'),
  theta: info('theta', 'The level that variance drifts back to over time (variance, not volatility).', 'Variance dynamics'),
  xi: info('xi', 'How violently the variance itself moves around.', 'Variance dynamics'),
  rho: info('rho', 'Correlation between price moves and volatility moves. Usually negative: volatility rises when prices fall.', 'Variance dynamics'),
  v0: info('v0', 'Variance at the start of the simulation (today).', 'Variance dynamics'),
  omega: info('omega', 'The constant baseline term in the variance equation.', 'Volatility clustering'),
  alpha: info('alpha', "How strongly yesterday's surprise feeds into today's variance.", 'Volatility clustering'),
  beta: info('beta', "How much of yesterday's variance carries over. Close to 1 means volatility is slow to calm down.", 'Volatility clustering'),
  gamma: info('gamma', 'Extra reaction to negative shocks (the leverage effect).', 'Volatility clustering'),
  nu: info('nu', 'Degrees of freedom of the Student T shocks. Lower means fatter tails; above about 30 is close to normal.', 'Tail shape'),
  delta: info('delta', 'Scale parameter of the Normal Inverse Gaussian distribution (overall width of the moves).', 'Tail shape'),
  mu_adjust: info('mu_adjust', 'Shift applied to the resampled returns so the average drift matches the target.', 'Resampling'),
  window: info('window', 'How many of the most recent daily returns are used for resampling.', 'Resampling'),
  block_length: info('block_length', 'Mean number of consecutive days copied at once. Longer blocks keep more of the streak structure.', 'Resampling'),
  means: info('means', 'Average daily return in each hidden state.', 'Regimes'),
  vols: info('vols', 'Daily volatility in each hidden state.', 'Regimes'),
  transition_matrix: info('transition_matrix', 'Probability of moving from each state (row) to each state (column) from one day to the next.', 'Regimes'),
  correlation: info('correlation', 'How the assets move together (fitted from history).', 'Several assets'),
  df: info('df', 'Degrees of freedom of the Student T copula. Lower means assets crash together more often.', 'Several assets'),
  family: info('family', 'Gaussian or Student T dependence.', 'Several assets'),
  weights: info('weights', 'Share of the portfolio in each asset.', 'Several assets'),
}

/** Display order of the groups. */
export const PARAM_GROUP_ORDER: ParamGroup[] = [
  'Drift and volatility', 'Jumps', 'Variance dynamics', 'Volatility clustering', 'Tail shape', 'Resampling', 'Regimes', 'Several assets', 'Other',
]

/** Group parameter keys for display, keeping the API order inside a group and dropping empty groups. */
export function groupParams(keys: string[], engine?: string): { group: ParamGroup; keys: string[] }[] {
  return PARAM_GROUP_ORDER.map((group) => ({ group, keys: keys.filter((k) => paramGroup(k, engine) === group) })).filter((g) => g.keys.length > 0)
}

/** Plain-English note for a key, with the engine specific cases handled. */
export function paramInfo(key: string, engine?: string): ParamInfo | undefined {
  if (engine === 'vg') {
    if (key === 'theta') return { title: 'Skew', help: 'Drift of the Variance Gamma time change; positive skews returns up, negative skews them down.', group: 'Tail shape' }
    if (key === 'nu') return { title: 'Tail thickness', help: 'Variance of the Gamma time change. Higher means fatter tails.', group: 'Tail shape' }
  }
  if (engine === 'nig') {
    if (key === 'alpha') return { title: 'Tail heaviness', help: 'Controls how heavy the tails are. Lower means fatter tails.', group: 'Tail shape' }
    if (key === 'beta') return { title: 'Skew', help: 'Asymmetry of the Normal Inverse Gaussian distribution; positive skews returns up.', group: 'Tail shape' }
  }
  if (engine === 'merton' && key === 'mu') return { title: 'Daily drift, diffusion part', help: PARAM_INFO.mu.help, group: 'Drift and volatility' }
  return PARAM_INFO[key]
}

/** The full word label of a fitted parameter for this engine (engine specific names win over the shared dictionary). */
export function paramLabel(key: string, engine?: string): string {
  return paramInfo(key, engine)?.title ?? paramName(key)
}

/** Group for a key, honouring engine specific cases (used so Normal Inverse Gaussian alpha and beta are not shown as GARCH terms). */
export function paramGroup(key: string, engine?: string): ParamGroup {
  return paramInfo(key, engine)?.group ?? 'Other'
}
