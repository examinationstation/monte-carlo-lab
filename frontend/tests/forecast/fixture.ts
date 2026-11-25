import type { Forecast } from '../../src/api/client'

type Score = Forecast['scores'][number]

/** Built from the generated schema types (not a captured response). */
export function score(model: string, over: Partial<Score> = {}): Score {
  return {
    model, n_origins: 13, rmse: 0.05, mae: 0.04, mape: 3.2, directional_accuracy: 0.54,
    crps: 0.03, pinball: 0.01, coverage90: 0.88, coverage50: 0.49, winkler90: 0.31,
    crps_by_horizon: [0.01, 0.015, 0.02, 0.025, 0.03], beats_random_walk: false, dm_stat: 0.5, dm_pvalue: 0.6,
    pit_values: [], pit_hist: [1, 2, 1, 1, 2, 1, 1, 2, 1, 1], conformal_applied: false, conformal_n_applied: 0, conformal_n_records: 13,
    warnings: [], ...over,
  }
}

export const RW = score('random_walk', { crps: 0.032, beats_random_walk: null, dm_stat: null, dm_pvalue: null })
export const DRIFT = score('drift', { crps: 0.03, beats_random_walk: true, dm_stat: -2.8, dm_pvalue: 0.012 })
export const ARIMA = score('arima', { crps: 0.031, beats_random_walk: true, dm_stat: -2.1, dm_pvalue: 0.03, conformal_applied: true, conformal_n_applied: 4, conformal_n_records: 25 })
export const LGBM = score('lightgbm', { crps: 0.034, beats_random_walk: false, dm_stat: 1.1, dm_pvalue: 0.27, warnings: ['lightgbm: few training rows'] })

const dates = (start: string, n: number): string[] => {
  const d0 = new Date(`${start}T00:00:00Z`)
  return Array.from({ length: n }, (_, i) => new Date(d0.getTime() + i * 86400000).toISOString().slice(0, 10))
}

export function makeForecast(scores: Score[] = [DRIFT, ARIMA, RW, LGBM], over: Partial<Forecast> = {}): Forecast {
  const fdates = dates('2025-01-01', 5)
  return {
    run_id: 'run_fc_1',
    schema_version: 2,
    request: {
      data: { symbol: 'SPY' }, models: scores.map((s) => s.model) as never, engines: [], horizon_days: 5, holdout_days: 250,
      step: 20, seed: 42, conformal: true, n_samples: 1000, max_origins: 60,
    },
    data: { symbol: 'SPY', asset_class: 'equity', source: 'sample', is_sample: true, first: '2020-01-01', last: '2024-12-31', n_bars: 1250, periods_per_year: 252, warnings: ['data: sample bars'] },
    actual_dates: dates('2024-12-01', 31),
    actual: Array.from({ length: 31 }, (_, i) => 100 + i * 0.3),
    holdout_start: '2024-12-10',
    series: scores.map((s, k) => ({
      model: s.model, train_end: '2024-12-31', dates: fdates,
      point: fdates.map((_, i) => 110 + i + k), lo90: fdates.map((_, i) => 104 + i + k), hi90: fdates.map((_, i) => 116 + i + k),
      lo50: fdates.map((_, i) => 107 + i + k), hi50: fdates.map((_, i) => 113 + i + k),
    })),
    scores,
    ensemble_weights: {},
    warnings: ['conformal recalibration applies to the scored holdout forecasts'],
    runtime_ms: 4200,
    ...over,
  }
}

/** Shape of GET /runs/{id}/origins for one model (n total origins, a page of `limit`). */
export function originsResponse(model: string, total: number, offset: number, limit: number) {
  const mk = (i: number) => ({
    origin: `2024-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + Math.floor(i / 12)).padStart(2, '0')}T00:00:00+00:00`,
    actual: [0.001, 0.002, 0.01 * (i + 1)], point: [0.0, 0.001, 0.002], quantiles: {}, samples: [], warnings: [],
  })
  const all = Array.from({ length: total }, (_, i) => mk(i))
  return {
    run_id: 'run_fc_1', horizon_days: 3, samples_kept: 500, offset, limit,
    models: {
      [model]: {
        conformal_applied: false, conformal_info: null, n_origins_total: total,
        records: all.slice(offset, offset + limit), raw_records: null,
        per_origin_losses: { origin: all.map((r) => r.origin), crps: all.map((_, i) => 0.01 + i / 1000), pit: all.map((_, i) => (i % 10) / 10 + 0.05) },
      },
    },
  }
}
