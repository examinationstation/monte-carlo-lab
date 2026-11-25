import type { OptimiseResult } from '../../src/api/client'

type Surf = NonNullable<OptimiseResult['surface']>

export function makeResult(over: Partial<OptimiseResult> = {}): OptimiseResult {
  const xs = [10, 20, 30, 40]
  const ys = [100, 150, 200, 250]
  // 4x4 grid, best (0.9) at fast=30 / slow=200 with strong neighbours: a plateau.
  const z: number[][] = [
    [0.2, 0.3, 0.4, 0.3],
    [0.3, 0.6, 0.7, 0.5],
    [0.4, 0.7, 0.9, 0.7],
    [0.3, 0.5, 0.6, 0.4],
  ]
  const trials: { params: Record<string, number>; value: number | null }[] = []
  ys.forEach((slow, iy) => xs.forEach((fast, ix) => trials.push({ params: { fast, slow }, value: z[iy][ix] })))
  const surface: Surf = { x_param: 'fast', y_param: 'slow', xs, ys, z }
  return {
    run_id: 'run_opt_1',
    schema_version: 1,
    request: {
      data: { symbol: 'SPY', interval: '1d', source: 'auto' },
      strategy: 'sma_cross',
      strategy_params: {},
      n_trials: 5,
      space: { fast: xs, slow: ys },
      method: 'grid',
      n_iter: 50,
      objective: 'sharpe',
      oos_fraction: 0.3,
      costs: { commission_bps: 1, slippage_bps: 2, spread_bps: 1, impact_coef: 0, borrow_bps_annual: 0, funding_bps_daily: 0, notional: 100000 },
      seed: 42,
    },
    data: { symbol: 'SPY', asset_class: 'equity', source: 'yahoo', is_sample: false, first: '2015-01-02', last: '2024-12-31', n_bars: 2500, periods_per_year: 252, warnings: [] },
    trials,
    best_params: { fast: 30, slow: 200 },
    best_value: 0.9,
    oos_value: 0.5,
    surface,
    plateau_score: 0.78,
    overfit_warning: false,
    deflated_sharpe: 0.61,
    probabilistic_sharpe: 0.97,
    min_track_record_length: 1200,
    pbo: 0.35,
    pbo_logits: [-1.2, -0.4, 0.1, 0.5, 0.9, 1.3, 0.2, -0.1],
    n_trials: 16,
    n_trials_logged: 21,
    warnings: [],
    runtime_ms: 1234,
    ...over,
  } as OptimiseResult
}

/** Optuna run: binned surface with null cells, spike best cell, OOS below zero. */
export function makeSpikeResult(): OptimiseResult {
  const xs = [12.5, 37.5, 62.5]
  const ys = [110, 150, 190]
  const z: (number | null)[][] = [
    [0.1, null, 0.05],
    [null, 1.0, 0.1],
    [0.1, 0.05, null],
  ]
  const base = makeResult()
  return makeResult({
    request: { ...base.request, method: 'optuna', space: { fast: [5, 70], slow: [100, 200], k: [1, 3] } },
    surface: { x_param: 'fast', y_param: 'slow', xs, ys, z },
    best_params: { fast: 40, slow: 150, k: 2.1 },
    best_value: 1.0,
    oos_value: -0.4,
    plateau_score: 0.1,
    overfit_warning: true,
    pbo: null,
    pbo_logits: [],
    deflated_sharpe: null,
    probabilistic_sharpe: null,
    min_track_record_length: null,
    trials: [
      { params: { fast: 40, slow: 150, k: 2.1 }, value: 1.0 },
      { params: { fast: 10, slow: 120, k: 1.4 }, value: 0.1 },
      { params: { fast: 60, slow: 190, k: 2.9 }, value: null },
    ],
    warnings: [
      'space has more than 2 parameters: the surface shows the best value over the hidden ones',
      'random/optuna surface is binned (max 10 bins per axis); plateau_score is rougher',
    ],
  })
}
