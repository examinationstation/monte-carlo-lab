import {
  ChartColumn, FlaskConical, GitCompare, History, House, Images, Layers, Radar, SlidersHorizontal, Sparkles, SquareTerminal, TrendingUp, Waypoints,
  type LucideIcon,
} from 'lucide-react'

/**
 * View metadata: the single source of truth for ids, labels, icons, groups and one-line questions.
 * A leaf module (no view imports) so components such as PageHeader can use it without import cycles.
 */
export interface ViewMeta {
  id: ViewId
  /** Navigation and command palette label. */
  label: string
  /** Page title (PageHeader h1). */
  title: string
  icon: LucideIcon
  group: ViewGroup
  /** At most 6 words. */
  blurb: string
  /** Plain-English "what this answers" line under the page title: at most 7 words (Wave 11). */
  question: string
}

export type ViewId =
  | 'home' | 'intro' | 'simulate' | 'distribution' | 'compare' | 'convergence' | 'regime'
  | 'forecast' | 'backtest' | 'optimiser' | 'gallery' | 'history' | 'console'

export type ViewGroup = 'Overview' | 'Simulate' | 'Predict' | 'Strategy' | 'Workspace'
export const VIEW_GROUPS: readonly ViewGroup[] = ['Overview', 'Simulate', 'Predict', 'Strategy', 'Workspace']

/** Navigation order. */
export const VIEWS: readonly ViewMeta[] = [
  {
    id: 'home', label: 'Home', title: 'Omega Monte Carlo Lab', icon: House, group: 'Overview',
    blurb: 'A live look at the lab.',
    question: 'Simulate and test ideas honestly.',
  },
  {
    id: 'intro', label: 'Welcome', title: 'Welcome to the lab', icon: Sparkles, group: 'Overview',
    blurb: 'What this lab is for.',
    question: 'What can I do here?',
  },
  {
    id: 'simulate', label: 'Path Fan', title: 'Path Fan', icon: Waypoints, group: 'Simulate',
    blurb: 'Thousands of possible price paths.',
    question: 'What range could this price reach?',
  },
  {
    id: 'distribution', label: 'Distribution', title: 'Distribution', icon: ChartColumn, group: 'Simulate',
    blurb: 'Where paths end, plus bad cases.',
    question: 'How likely is a big loss?',
  },
  {
    id: 'compare', label: 'Engine Compare', title: 'Engine Compare', icon: GitCompare, group: 'Simulate',
    blurb: 'Models side by side.',
    question: 'Do the models agree on risk?',
  },
  {
    id: 'convergence', label: 'Convergence', title: 'Convergence', icon: Layers, group: 'Simulate',
    blurb: 'Is the answer stable yet?',
    question: 'Have I simulated enough paths?',
  },
  {
    id: 'regime', label: 'Regime', title: 'Regime', icon: Radar, group: 'Simulate',
    blurb: 'Calm and stormy regimes.',
    question: 'Is the market calm or stormy?',
  },
  {
    id: 'forecast', label: 'Forecast Lab', title: 'Forecast Lab', icon: TrendingUp, group: 'Predict',
    blurb: 'Models against a naive baseline.',
    question: 'Which models beat a naive baseline?',
  },
  {
    id: 'backtest', label: 'Backtest Studio', title: 'Backtest Studio', icon: FlaskConical, group: 'Strategy',
    blurb: 'Test a rule, measure the luck.',
    question: 'Would this strategy survive overfitting?',
  },
  {
    id: 'optimiser', label: 'Optimiser', title: 'Optimiser', icon: SlidersHorizontal, group: 'Strategy',
    blurb: 'Search settings, spot lucky spikes.',
    question: 'Is the best setting robust?',
  },
  {
    id: 'gallery', label: 'Gallery', title: 'Gallery', icon: Images, group: 'Workspace',
    blurb: 'Charts and tables you saved.',
    question: 'Where are my saved charts?',
  },
  {
    id: 'history', label: 'Run History', title: 'Run History', icon: History, group: 'Workspace',
    blurb: 'Reopen and compare past runs.',
    question: 'What did I run before?',
  },
  {
    id: 'console', label: 'Console', title: 'Omega Console', icon: SquareTerminal, group: 'Workspace',
    blurb: 'The build, decisions and lessons.',
    question: 'What is the build doing?',
  },
]

/** A short line about each group (at most 6 words), shown in the mega menu. */
export const GROUP_INFO: Record<ViewGroup, { label: string; blurb: string }> = {
  Overview: { label: 'Overview', blurb: 'A live look at the lab.' },
  Simulate: { label: 'Simulate', blurb: 'Draw thousands of possible price paths.' },
  Predict: { label: 'Predict', blurb: 'Score forecasts on unseen data.' },
  Strategy: { label: 'Strategy', blurb: 'Test rules, check for luck.' },
  Workspace: { label: 'Workspace', blurb: 'Gallery, history and the build console.' },
}

export const VIEW_BY_ID = Object.fromEntries(VIEWS.map((v) => [v.id, v])) as Record<ViewId, ViewMeta>

/** Alt+digit order, kept from before the Wave 8 redesign so muscle memory still works
 * (Alt+1..9 then Alt+0). Home has no shortcut. */
const SHORTCUT_ORDER: ViewId[] = [
  'simulate', 'distribution', 'compare', 'forecast', 'backtest',
  'optimiser', 'regime', 'convergence', 'history', 'console',
]

/** Keyboard shortcut digit for a view (Alt+digit), or null for Home. */
export function viewShortcut(id: ViewId): string | null {
  const i = SHORTCUT_ORDER.indexOf(id)
  return i < 0 ? null : String((i + 1) % 10)
}

export function viewForShortcut(key: string): ViewId | null {
  const ids = SHORTCUT_ORDER
  if (!/^[0-9]$/.test(key)) return null
  return ids[key === '0' ? 9 : Number(key) - 1] ?? null
}
