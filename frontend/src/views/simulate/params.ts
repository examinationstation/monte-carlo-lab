import { N_PATHS_MAX, N_PATHS_MIN, initialSimState } from '../../state/simStore'

export const N_MIN = N_PATHS_MIN
export const N_MAX = N_PATHS_MAX
const SLIDER_STEPS = 1000

/** Log-scale slider position (0..1000) <-> n_paths (1,000..100,000). */
export const nToPos = (n: number) =>
  Math.round((Math.log10(Math.min(N_MAX, Math.max(N_MIN, n))) - 3) / 2 * SLIDER_STEPS)
export const posToN = (p: number) => {
  const raw = Math.pow(10, 3 + (p / SLIDER_STEPS) * 2)
  // 3 significant figures so the readout stays tidy
  const mag = Math.pow(10, Math.floor(Math.log10(raw)) - 2)
  return Math.min(N_MAX, Math.max(N_MIN, Math.round(raw / mag) * mag))
}

/** Horizon quick picks: trading days in 1, 3, 5 and 10 years. */
export const HORIZON_MARKS = [
  { value: 252, label: '1Y' },
  { value: 756, label: '3Y' },
  { value: 1260, label: '5Y' },
  { value: 2520, label: '10Y' },
]

export const round1 = (v: number) => Math.round(v * 10) / 10

/** True when a committed daily value is the fitted one: equal, or equal as displayed (annual percent, 1 decimal). */
export function isFitted(daily: number, fitted: number, toAnnualPct: (d: number) => number): boolean {
  if (Math.abs(daily - fitted) <= 1e-12 * Math.max(1, Math.abs(fitted))) return true
  return round1(toAnnualPct(daily)) === round1(toAnnualPct(fitted))
}

/** True when any input that lives inside the form's Advanced block (drift and volatility overrides live in the main form) differs from its default (the block then opens by itself). */
export function hasAdvancedInputs(s: {
  engine: string; overrides?: Record<string, number>; start: string | null; end: string | null; source: string
  antithetic: boolean; qmc: boolean; target: number | null; stop: number | null; seed: number
}): boolean {
  return (
    s.engine !== initialSimState.engine ||
    s.start != null ||
    s.end != null ||
    s.source !== initialSimState.source ||
    s.antithetic ||
    s.qmc ||
    s.target != null ||
    s.stop != null ||
    s.seed !== initialSimState.seed
  )
}
