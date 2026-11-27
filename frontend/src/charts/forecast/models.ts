import {
  Binary, BrainCircuit, Combine, Cpu, Dices, Network, Sigma, Spline, TrendingUp, TreeDeciduous, Waves, Activity, Layers, Shuffle, Zap, Boxes,
  type LucideIcon,
} from 'lucide-react'

/** The API's /models list has no group field, so the grouping lives here (names are the API's own). */
export const MODEL_GROUPS: { id: string; label: string; blurb: string; models: string[] }[] = [
  { id: 'baselines', label: 'Baselines', blurb: 'Simple rules every fancy model has to beat.', models: ['random_walk', 'drift', 'hist_mean'] },
  { id: 'statistical', label: 'Statistical', blurb: 'Classic time series models.', models: ['arima', 'ets', 'bayes_drift'] },
  { id: 'volatility', label: 'Volatility', blurb: 'Models of how wide the range is.', models: ['garch_vol', 'hybrid_mc'] },
  { id: 'ml', label: 'Machine learning', blurb: 'Learned from technical features.', models: ['quantile_reg', 'lightgbm', 'random_forest'] },
  { id: 'deep', label: 'Deep learning', blurb: 'Neural nets. Slowest option.', models: ['lstm', 'gru', 'tft_lite'] },
  { id: 'ensemble', label: 'Ensemble', blurb: 'Blends the other models.', models: ['ensemble'] },
]

export const MODEL_ICON: Record<string, LucideIcon> = {
  random_walk: Shuffle, drift: TrendingUp, hist_mean: Sigma, arima: Waves, ets: Spline, bayes_drift: Dices,
  garch_vol: Activity, hybrid_mc: Boxes, quantile_reg: Binary, lightgbm: Zap, random_forest: TreeDeciduous,
  lstm: BrainCircuit, gru: Network, tft_lite: Cpu, ensemble: Combine,
}
export const FALLBACK_MODEL_ICON: LucideIcon = Layers
export const modelIcon = (name: string): LucideIcon => MODEL_ICON[name] ?? (name.startsWith('mc:') ? Boxes : FALLBACK_MODEL_ICON)

export const DEEP_MODELS: readonly string[] = ['lstm', 'gru', 'tft_lite']
export const isDeepModel = (name: string): boolean => DEEP_MODELS.includes(name)
export const DEEP_HINT = 'slower: trains at every origin'

/** Group id of a model name ("mc:gbm" engine models are their own group). */
export function groupOf(name: string): string {
  if (name.startsWith('mc:')) return 'engines'
  return MODEL_GROUPS.find((g) => g.models.includes(name))?.id ?? 'other'
}
export const groupLabel = (name: string): string => MODEL_GROUPS.find((g) => g.id === groupOf(name))?.label ?? (name.startsWith('mc:') ? 'Monte Carlo engine' : 'Other')

export interface GroupedModels<T extends { name: string }> {
  id: string
  label: string
  blurb: string
  items: T[]
}

/** Split the API model list into the display groups (order kept; unknown names go to "Other"). */
export function groupModels<T extends { name: string }>(list: readonly T[]): GroupedModels<T>[] {
  const out: GroupedModels<T>[] = []
  const used = new Set<string>()
  for (const g of MODEL_GROUPS) {
    const items = g.models.map((n) => list.find((m) => m.name === n)).filter((m): m is T => !!m)
    items.forEach((m) => used.add(m.name))
    if (items.length > 0) out.push({ id: g.id, label: g.label, blurb: g.blurb, items })
  }
  const rest = list.filter((m) => !used.has(m.name))
  if (rest.length > 0) out.push({ id: 'other', label: 'Other', blurb: '', items: [...rest] })
  return out
}

/** Plain-English one-liners (the API description is technical and goes in the info tooltip). */
export const MODEL_BLURB: Record<string, string> = {
  random_walk: 'Assumes tomorrow is today plus noise: the baseline every model must beat.',
  drift: 'Like the random walk, but leans in the direction prices have recently trended.',
  hist_mean: 'Expects returns to look like their long run average.',
  arima: 'A classic model that looks for short term patterns in past returns.',
  ets: 'Smooths recent price moves to project the trend forward.',
  bayes_drift: 'Starts unsure about the trend and updates its belief as data arrives.',
  garch_vol: 'Focuses on how wide the range is: calm spells stay calm, wild spells stay wild.',
  hybrid_mc: 'Blends a model forecast with a Monte Carlo simulation around it.',
  quantile_reg: 'Learns how recent technical signals shift the low, middle and high outcomes.',
  lightgbm: 'A fast learner built from decision trees that predicts the range of outcomes from market features.',
  random_forest: 'Many decision trees vote on the likely range of outcomes.',
  lstm: 'A small neural network that learns patterns in recent returns.',
  gru: 'A lighter neural network that learns patterns in recent returns.',
  tft_lite: 'A compact neural network that uses attention to forecast several days ahead.',
  ensemble: 'Blends the other models, giving more weight to those that scored better.',
}
/** One-liner for a model, falling back to the API text for unknown names. */
export const modelBlurb = (name: string, apiText = ''): string => MODEL_BLURB[name] ?? apiText
