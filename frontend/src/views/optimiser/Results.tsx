import type { OptimiseResult } from '../../api/client'
import { LogitHistogram, PboGauge, SurfaceChart } from '../../charts/optimiser'
import { MetricCard, WarningList } from '../../components'
import { TrialsTable } from './TrialsTable'

const f = (v: number | null | undefined, d = 3) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(d) : null)

export type Verdict = 'plateau' | 'spike' | 'undefined'

export function verdict(plateau: number | null | undefined): Verdict {
  if (typeof plateau !== 'number' || !Number.isFinite(plateau)) return 'undefined'
  return plateau < 0.5 ? 'spike' : 'plateau'
}

/** Reasons the API flagged overfitting, derived from numbers it returned. */
export function overfitReasons(r: Pick<OptimiseResult, 'plateau_score' | 'oos_value' | 'best_value'>): string[] {
  const out: string[] = []
  if (verdict(r.plateau_score) === 'spike') {
    out.push(`The best cell is an isolated spike: its neighbours score a median of ${f(r.plateau_score, 2)} of the best (below 0.5).`)
  }
  if (typeof r.oos_value === 'number' && r.oos_value < 0 && typeof r.best_value === 'number' && r.best_value > 0) {
    out.push(`The best in-sample configuration loses money on the held-out tail (OOS ${f(r.oos_value)} vs in-sample ${f(r.best_value)}).`)
  }
  return out
}

export function OptimiseResults({ r }: { r: OptimiseResult }) {
  const v = verdict(r.plateau_score)
  const reasons = overfitReasons(r)
  const nParams = Object.keys(r.request.space).length
  const projection = r.warnings.filter((w) => /more than 2 parameters/i.test(w))
  const oosNote = typeof r.oos_value === 'number' && r.oos_value < 0 && typeof r.best_value === 'number' && r.best_value > 0
  const nBars = r.data.n_bars
  const minTrl = r.min_track_record_length
  const enough = typeof minTrl === 'number' && Number.isFinite(minTrl) ? nBars >= minTrl : null
  const bestText = Object.entries(r.best_params)
    .map(([k, val]) => `${k}=${String(val)}`)
    .join(', ')
  return (
    <div className="grid gap-3" data-testid="optimise-results">
      {r.data.is_sample && (
        <div role="alert" data-testid="sample-banner" className="glass px-3 py-2 text-sm font-semibold" style={{ borderColor: 'var(--c1)' }}>
          SAMPLE data: synthetic prices, not a real market.
        </div>
      )}
      {r.overfit_warning && (
        <div role="alert" data-testid="overfit-banner" className="glass p-3" style={{ border: '2px solid var(--c6)' }}>
          <p className="text-base font-bold">
            <span aria-hidden="true">{'⚠ '}</span>Overfit warning: do not trust the best parameters.
          </p>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {reasons.length > 0 ? reasons.map((x) => <li key={x}>{x}</li>) : <li>The API flagged this run as likely overfit.</li>}
          </ul>
        </div>
      )}

      <section className="glass grid gap-2 p-3" aria-label="Plateau or spike" data-testid="plateau-verdict">
        <div className="flex flex-wrap items-baseline gap-3">
          <h3 className="text-sm font-semibold">Plateau vs spike</h3>
          <span className="text-lg font-semibold" data-testid="verdict-label">
            {v === 'plateau' ? 'Plateau (robust)' : v === 'spike' ? 'Isolated spike (fragile)' : 'Undefined'}
          </span>
          <span data-testid="plateau-score">score {f(r.plateau_score, 2) ?? '—'}</span>
        </div>
        <p className="text-xs" style={{ color: 'var(--text-dim)' }}>
          Plateau score = median neighbour / best (the best cell's neighbours within one step). Below 0.5 means the best cell is an isolated spike.
          {v === 'undefined' && ' It is undefined when the best value is not positive or the best cell has no scored neighbours.'}
        </p>
      </section>

      {nParams > 2 && (
        <div role="note" data-testid="projection-note" className="glass px-3 py-2 text-sm" style={{ borderColor: 'var(--c1)' }}>
          {projection[0] ?? 'The space has more than 2 parameters: the surface shows the best value over the hidden ones.'} (max-projection onto{' '}
          {r.surface ? `${r.surface.x_param} and ${r.surface.y_param}` : 'the two axes'})
        </div>
      )}

      <section className="glass p-3" aria-label="Parameter surface">
        <SurfaceChart surface={r.surface ?? null} />
      </section>

      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }} data-testid="cards-row">
        <MetricCard label="Best params" value={bestText || null} help="Best configuration found in-sample." />
        <MetricCard label="Best in-sample value" value={f(r.best_value)} help={`In-sample ${r.request.objective} of the best configuration.`} />
        <div>
          <MetricCard label="OOS value" value={f(r.oos_value)} help="The best parameters scored on the held-out tail (oos_fraction)." />
          {oosNote && (
            <p role="note" data-testid="oos-note" className="mt-1 text-xs" style={{ color: 'var(--c6)' }}>
              OOS is negative while in-sample is positive: the edge did not survive out of sample.
            </p>
          )}
        </div>
        <MetricCard label="PSR" value={f(r.probabilistic_sharpe)} help="Probabilistic Sharpe: probability the true Sharpe exceeds 0 (in-sample, best config)." />
        <MetricCard
          label="DSR"
          value={f(r.deflated_sharpe)}
          help={`Deflated Sharpe, deflated by ${r.n_trials} trials. Tried in this run: ${r.trials.length}. Distinct configurations logged for this symbol and strategy: ${r.n_trials_logged}. Requested n_trials: ${r.request.n_trials}.`}
        />
        <div>
          <MetricCard
            label="MinTRL (bars)"
            value={f(minTrl, 0)}
            help="Minimum track record length: bars needed for the Sharpe to be significant."
          />
          <p className="mt-1 text-xs" style={{ color: 'var(--text-dim)' }} data-testid="mintrl-vs-bars">
            vs {nBars} bars available{enough === null ? '' : enough ? ': enough data' : ': not enough data'}
          </p>
        </div>
        <div>
          <MetricCard label="PBO" value={f(r.pbo, 2)} help="Probability of backtest overfitting (CSCV): share of splits where the in-sample winner ranks below the out-of-sample median." />
          <div className="mt-2">
            <PboGauge pbo={r.pbo} />
          </div>
        </div>
      </div>
      <ul className="grid gap-1 text-xs" style={{ color: 'var(--text-dim)' }} data-testid="trial-counts">
        <li data-testid="count-tried">Tried in this run: {r.trials.length}</li>
        <li data-testid="count-logged">Distinct configurations logged for this symbol and strategy: {r.n_trials_logged}</li>
        <li data-testid="count-dsr">DSR deflated by: {r.n_trials} trials</li>
      </ul>

      {r.pbo_logits.length > 0 && (
        <section className="glass p-3" aria-label="PBO logits">
          <h3 className="mb-1 text-sm font-semibold">PBO logit distribution</h3>
          <LogitHistogram logits={r.pbo_logits} />
        </section>
      )}

      <WarningList warnings={[...new Set([...r.data.warnings, ...r.warnings])]} />
      <TrialsTable trials={r.trials} runId={r.run_id} />
    </div>
  )
}
