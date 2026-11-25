import {
  ChartColumn, FlaskConical, GitCompare, History, House, Layers, Radar, SlidersHorizontal, SquareTerminal, TrendingUp, Waypoints,
  type LucideIcon,
} from 'lucide-react'

/**
 * View metadata: the single source of truth for ids, labels, icons, groups and one-line questions.
 * A leaf module (no view imports) so components such as PageHeader can use it without import cycles.
 */
export interface ViewMeta {
  id: ViewId
  /** Sidebar / command palette label. */
  label: string
  /** Page title (PageHeader h1). */
  title: string
  icon: LucideIcon
  group: ViewGroup
  /** One sentence for the Home quick-start card. */
  blurb: string
  /** Plain-English "what this answers" line under the page title. */
  question: string
}

export type ViewId =
  | 'home' | 'simulate' | 'distribution' | 'compare' | 'convergence' | 'regime'
  | 'forecast' | 'backtest' | 'optimiser' | 'history' | 'console'

export type ViewGroup = 'Overview' | 'Simulate' | 'Predict' | 'Strategy' | 'Workspace'
export const VIEW_GROUPS: readonly ViewGroup[] = ['Overview', 'Simulate', 'Predict', 'Strategy', 'Workspace']

/** Sidebar order. */
export const VIEWS: readonly ViewMeta[] = [
  {
    id: 'home', label: 'Home', title: 'Omega Monte Carlo Lab', icon: House, group: 'Overview',
    blurb: 'Start here: a live look at what a simulation produces.',
    question: 'Plan, simulate and test ideas with honest statistics.',
  },
  {
    id: 'simulate', label: 'Path Fan', title: 'Path Fan', icon: Waypoints, group: 'Simulate',
    blurb: 'Simulate thousands of possible price paths and see the fan of outcomes.',
    question: 'What range of prices could this asset reach, and how likely is each outcome?',
  },
  {
    id: 'distribution', label: 'Distribution', title: 'Distribution', icon: ChartColumn, group: 'Simulate',
    blurb: 'See where the paths end up and how bad the bad cases are (VaR, CVaR).',
    question: 'How likely is a big loss at the end of the horizon?',
  },
  {
    id: 'compare', label: 'Engine Compare', title: 'Engine Compare', icon: GitCompare, group: 'Simulate',
    blurb: 'Run several models side by side and see where they disagree.',
    question: 'Do different models agree about the risk, and which are better calibrated?',
  },
  {
    id: 'convergence', label: 'Convergence', title: 'Convergence', icon: Layers, group: 'Simulate',
    blurb: 'Check whether you simulated enough paths for a stable answer.',
    question: 'Have I simulated enough paths for the answer to stop moving?',
  },
  {
    id: 'regime', label: 'Regime', title: 'Regime', icon: Radar, group: 'Simulate',
    blurb: 'Split history into calm and stormy regimes and simulate from each.',
    question: 'Is the market calm or stormy right now, and how does that change the outlook?',
  },
  {
    id: 'forecast', label: 'Forecast Lab', title: 'Forecast Lab', icon: TrendingUp, group: 'Predict',
    blurb: 'Race forecasting models against a random-walk baseline on data they never saw.',
    question: 'Which models really beat a naive baseline when scored on unseen data?',
  },
  {
    id: 'backtest', label: 'Backtest Studio', title: 'Backtest Studio', icon: FlaskConical, group: 'Strategy',
    blurb: 'Test a trading rule and measure how much of the result could be luck.',
    question: 'Would this strategy have worked, once luck and overfitting are accounted for?',
  },
  {
    id: 'optimiser', label: 'Optimiser', title: 'Optimiser', icon: SlidersHorizontal, group: 'Strategy',
    blurb: 'Search a strategy\'s settings and check that the best one is not a lucky spike.',
    question: 'Which settings look best, and is that peak robust or a lucky spike?',
  },
  {
    id: 'history', label: 'Run History', title: 'Run History', icon: History, group: 'Workspace',
    blurb: 'Reopen any past run and compare two side by side.',
    question: 'What did I run before, and how do two runs differ?',
  },
  {
    id: 'console', label: 'Console', title: 'Omega Console', icon: SquareTerminal, group: 'Workspace',
    blurb: 'Watch the project\'s build waves, decisions and lessons.',
    question: 'What is the build orchestrator doing, and what has it decided?',
  },
]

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
