import { useSimStore } from './simStore'

export type PresetId = 'conservative' | 'balanced' | 'aggressive'

export interface Preset {
  id: PresetId
  label: string
  line: string
  driftMult: number
  volMult: number
  horizon: number
}

/** UI shortcuts that set the drift and volatility inputs. They never change engine maths. */
export const PRESETS: readonly Preset[] = [
  { id: 'conservative', label: 'Conservative', line: 'Half the fitted drift, a quarter more volatility', driftMult: 0.5, volMult: 1.25, horizon: 252 },
  { id: 'balanced', label: 'Balanced', line: 'The fitted drift and volatility', driftMult: 1, volMult: 1, horizon: 252 },
  { id: 'aggressive', label: 'Aggressive', line: 'One and a half times the fitted drift', driftMult: 1.5, volMult: 1, horizon: 252 },
]

const REL_TOL = 1e-12

function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

/** A preset needs the engine to expose drift (mu) and volatility (sigma), and a fitted value for both. */
export function presetAvailable(paramKeys: string[] | undefined, fit: Record<string, unknown> | undefined): { ok: boolean; reason?: string } {
  if (!paramKeys || !paramKeys.includes('mu') || !paramKeys.includes('sigma')) {
    return { ok: false, reason: 'This model has no drift or volatility setting' }
  }
  if (!fit || !isNum(fit.mu) || !isNum(fit.sigma)) return { ok: false, reason: 'Run once to fit the model' }
  return { ok: true }
}

/** Sets mu and sigma overrides in DAILY units through the store actions, then the horizon. Never touches seed, paths or symbol. */
export function applyPreset(id: PresetId, fit: { mu: number; sigma: number }): void {
  const p = PRESETS.find((x) => x.id === id)
  if (!p) return
  const st = useSimStore.getState()
  if (p.driftMult === 1) st.resetOverride('mu')
  else st.setOverride('mu', fit.mu * p.driftMult)
  if (p.volMult === 1) st.resetOverride('sigma')
  else st.setOverride('sigma', fit.sigma * p.volMult)
  st.setHorizon(p.horizon)
}

function close(a: number, b: number): boolean {
  return Math.abs(a - b) <= REL_TOL * Math.max(Math.abs(a), Math.abs(b))
}

function matches(override: number | undefined, mult: number, fitted: number | undefined): boolean {
  if (mult === 1) return override === undefined
  if (override === undefined || fitted === undefined) return false
  return close(override, fitted * mult)
}

/** The preset the current inputs equal, or null. Without a fit only balanced (no mu or sigma override) can be told. */
export function activePreset(
  state: { overrides: Record<string, number>; horizon: number },
  fit: { mu: number; sigma: number } | undefined,
): PresetId | null {
  for (const p of PRESETS) {
    if (state.horizon !== p.horizon) continue
    if (matches(state.overrides.mu, p.driftMult, fit?.mu) && matches(state.overrides.sigma, p.volMult, fit?.sigma)) return p.id
  }
  return null
}
