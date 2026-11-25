import type { RunDiff, RunSummary, RunStatusBody } from '../../src/api/client'

/** Rows shaped like GET /runs (RunSummary in api/schemas.py). */
export const RUNS: RunSummary[] = [
  {
    run_id: 'r-sim', kind: 'simulate', status: 'done', symbol: 'SPY', method: 'gbm', seed: 1,
    created_at: '2026-11-20T10:00:00+00:00', runtime_ms: 1234, request_hash: 'h1', label: 'baseline', schema_version: 2,
  },
  {
    run_id: 'r-fc', kind: 'forecast', status: 'running', symbol: 'BTC/USD', method: 'random_walk', seed: 2,
    created_at: '2026-11-21T09:00:00+00:00', runtime_ms: null, request_hash: 'h2', label: '', schema_version: 2,
  },
  {
    run_id: 'r-bt', kind: 'backtest', status: 'cancelled', symbol: 'AAPL', method: 'sma_cross', seed: 3,
    created_at: '2026-11-19T08:00:00+00:00', runtime_ms: 420, request_hash: 'h3', label: 'cancelled one', schema_version: 2,
  },
  {
    run_id: 'r-err', kind: 'optimise', status: 'error', symbol: 'SPY', method: 'grid', seed: 4,
    created_at: '2026-11-18T08:00:00+00:00', runtime_ms: 90000, request_hash: 'h4', label: '', schema_version: 2,
  },
  {
    run_id: 'r-q', kind: 'simulate', status: 'queued', symbol: 'QQQ', method: 'heston', seed: 5,
    created_at: '2026-11-22T07:00:00+00:00', runtime_ms: null, request_hash: 'h5', label: '', schema_version: 2,
  },
]

/** Stored result of a done simulate run (only the fields the summary reads, plus one extra). */
export const SIM_RESULT: Record<string, unknown> = {
  run_id: 'r-sim',
  engine: 'gbm',
  n_paths: 10000,
  horizon_days: 30,
  stats: { var95: 0.12, cvar95: 0.15, p_up: 0.55, expected_return: 0.01 },
  warnings: [],
}

/** Same simulate result, but its data is SAMPLE (data.is_sample true). */
export const SIM_RESULT_SAMPLE: Record<string, unknown> = {
  ...SIM_RESULT,
  data: { symbol: 'SPY', is_sample: true },
}

/** Forecast result: scores arrive sorted by CRPS, nulls last. The top 3 by CRPS are ensemble, random_walk, garch_vol. */
export const FORECAST_RESULT: Record<string, unknown> = {
  run_id: 'r-fc',
  scores: [
    { model: 'ensemble', crps: 0.028 },
    { model: 'random_walk', crps: 0.029 },
    { model: 'garch_vol', crps: 0.03 },
    { model: 'lstm', crps: 0.031 },
    { model: 'drift', crps: null },
  ],
}

export const BACKTEST_RESULT: Record<string, unknown> = {
  run_id: 'r-bt',
  mode: 'walk_forward',
  strategy: 'sma_cross',
  metrics: { sharpe: 1.2345, deflated_sharpe: 0.4, pbo: 0.25 },
}

export const OPTIMISE_RESULT: Record<string, unknown> = {
  run_id: 'r-opt',
  best_params: { fast: 10, slow: 50 },
  best_value: 1.5,
}

/** GET /runs/{id} for a run still in flight. */
export const RUNNING_BODY: RunStatusBody = { run_id: 'r-fc', status: 'running', kind: 'forecast' }
export const CANCELLED_BODY: RunStatusBody = { run_id: 'r-bt', status: 'cancelled', kind: 'backtest', message: 'cancelled' }

/** GET /runs/{a}/diff/{b}. */
export const DIFF: RunDiff = {
  a: 'r-sim',
  b: 'r-bt',
  request_changes: { 'n_paths': [10000, 5000] },
  metric_changes: { sharpe: [1.2, null] },
}

export const EMPTY_DIFF: RunDiff = { a: 'r-sim', b: 'r-bt', request_changes: {}, metric_changes: {} }
