import { useMemo, useState } from 'react'
import type { EngineInfo, SimRequest, SimResult } from '../../api/client'
import { EmptyState, ErrorState, NumberField, ProgressBar } from '../../components'
import { useResultStore } from '../../state/resultStore'
import { useEngines } from '../useEngines'
import { CompareChart, MeanBandChart, SeChart, SeedChart } from '../../charts/convergence/Charts'
import {
  spread, tailMean, tailStdError, varianceReduction,
  type NamedSeries, type SeedMetric,
} from '../../charts/convergence/figures'
import { useSequentialRuns, type RunSpec, type SequentialRuns } from './useSequentialRuns'

export const DEFAULT_SMALL_N = 4096
export const SEED_MIN = 3
export const SEED_MAX = 10
export const SEED_DEFAULT = 5

export type Variant = 'pseudo' | 'antithetic' | 'qmc'
const VARIANT_LABEL: Record<Variant, string> = { pseudo: 'Pseudo-random', antithetic: 'Antithetic', qmc: 'QMC (Sobol)' }

const num = (v: number | null, d = 4) => (v === null || !Number.isFinite(v) ? '—' : v.toFixed(d))

/** Smaller request on the same symbol, engine and horizon; the variant sets the variance-reduction flags. */
export function variantRequest(base: SimRequest, v: Variant, nPaths: number): SimRequest {
  return { ...base, n_paths: nPaths, display_paths: 0, antithetic: v === 'antithetic', qmc: v === 'qmc' }
}

export function seedRequests(base: SimRequest, k: number, nPaths: number): RunSpec[] {
  const s0 = base.seed ?? 42
  return Array.from({ length: k }, (_, i) => ({ key: `seed-${s0 + i}`, req: { ...base, n_paths: nPaths, display_paths: 0, seed: s0 + i } }))
}

export interface CompareRow {
  key: Variant
  label: string
  nPaths: number
  mean: number | null
  se: number | null
  /** Var(pseudo) / Var(run). 1 for the baseline itself. */
  vr: number | null
}

export function compareRows(results: Partial<Record<Variant, SimResult>>): CompareRow[] {
  const base = tailStdError(results.pseudo?.convergence)
  return (['pseudo', 'antithetic', 'qmc'] as Variant[])
    .filter((k) => results[k])
    .map((k) => {
      const r = results[k]!
      const se = tailStdError(r.convergence)
      return {
        key: k, label: VARIANT_LABEL[k], nPaths: r.n_paths, mean: tailMean(r.convergence), se,
        vr: k === 'pseudo' ? (se === null ? null : 1) : base === null || se === null ? null : varianceReduction(base, se),
      }
    })
}

export function seedMetrics(results: SimResult[]): SeedMetric[] {
  return [
    { key: 'mean_terminal', label: 'Mean terminal price', values: results.map((r) => r.stats.mean_terminal), format: ',.2f' },
    { key: 'var95', label: 'VaR 95 (loss fraction)', values: results.map((r) => r.stats.var95), format: '.1%' },
    { key: 'p_up', label: 'P(up)', values: results.map((r) => r.stats.p_up), format: '.1%' },
  ]
}

const box = 'glass p-3'
const btn = 'glass cursor-pointer px-3 py-1 text-sm font-semibold'

function RunStatus({ runs, label }: { runs: SequentialRuns; label: string }) {
  if (runs.status === 'running') {
    const { done, total } = runs.progress
    return <ProgressBar pct={total ? (done / total) * 100 : null} stage={`${label}: run ${Math.min(done + 1, total)} of ${total}`} onCancel={runs.cancel} />
  }
  if (runs.status === 'cancelled') {
    return <p role="status" className="text-sm" style={{ color: 'var(--text-dim)' }}>Cancelled ({runs.progress.done} of {runs.progress.total} runs finished).</p>
  }
  if (runs.status === 'error' && runs.error) {
    return <ErrorState title={`${label} failed`} detail={runs.error.message} />
  }
  return null
}

function QmcVsMc({ base, engineInfo }: { base: SimRequest; engineInfo: EngineInfo | undefined }) {
  const runs = useSequentialRuns()
  const [n, setN] = useState<number | null>(DEFAULT_SMALL_N)
  const supportsAnti = !!engineInfo?.supports_antithetic
  const supportsQmc = !!engineInfo?.supports_qmc
  const [useAnti, setUseAnti] = useState(true)
  const [useQmc, setUseQmc] = useState(true)
  const nOk = n != null && Number.isFinite(n) && n >= 256 && n <= 100000

  const go = () => {
    if (!nOk) return
    const specs: RunSpec[] = [{ key: 'pseudo', req: variantRequest(base, 'pseudo', n!) }]
    if (supportsAnti && useAnti) specs.push({ key: 'antithetic', req: variantRequest(base, 'antithetic', n!) })
    if (supportsQmc && useQmc) specs.push({ key: 'qmc', req: variantRequest(base, 'qmc', n!) })
    void runs.start(specs)
  }
  const results = runs.results as Partial<Record<Variant, SimResult>>
  const rows = compareRows(results)
  const series: NamedSeries[] = rows.map((r) => ({ name: r.label, points: results[r.key]!.convergence }))
  const running = runs.status === 'running'

  return (
    <section className={box} aria-label="QMC versus MC" data-testid="qmc-section">
      <h3 className="text-sm font-semibold">QMC vs MC</h3>
      <p className="mb-2 text-xs" style={{ color: 'var(--text-dim)' }}>
        Re-runs {base.data.symbol} on the {base.engine ?? 'gbm'} engine ({base.horizon_days ?? 252} days) with fewer paths, three ways. The variance-reduction factor is
        Var(pseudo) / Var(variant) of the mean terminal price, from each run's own reported std error. For QMC and antithetic runs that std error treats the paths as independent,
        so it can misstate their true error: read the factor as indicative.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <NumberField label="Paths per run" value={n} onChange={setN} min={256} max={100000} step={256} hint="Default 4096 (QMC rounds up to a power of 2)" />
        <label className="flex items-center gap-1 text-sm" style={{ opacity: supportsAnti ? 1 : 0.5 }}>
          <input type="checkbox" checked={supportsAnti && useAnti} disabled={!supportsAnti} onChange={(e) => setUseAnti(e.target.checked)} />
          Antithetic{!supportsAnti && ' (not supported by this engine)'}
        </label>
        <label className="flex items-center gap-1 text-sm" style={{ opacity: supportsQmc ? 1 : 0.5 }}>
          <input type="checkbox" checked={supportsQmc && useQmc} disabled={!supportsQmc} onChange={(e) => setUseQmc(e.target.checked)} />
          QMC{!supportsQmc && ' (not supported by this engine)'}
        </label>
        <button type="button" className={btn} style={{ color: 'var(--accent)' }} disabled={running || !nOk} onClick={go}>
          Run comparison
        </button>
      </div>
      <div className="mt-2 grid gap-2">
        <RunStatus runs={runs} label="Comparison" />
        {rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="compare-table">
              <thead>
                <tr className="text-left text-xs" style={{ color: 'var(--text-dim)' }}>
                  <th className="py-1 pr-2">Method</th><th className="py-1 pr-2">Paths</th><th className="py-1 pr-2">Mean terminal</th><th className="py-1 pr-2">Std error</th><th className="py-1">Variance reduction</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key} data-testid="compare-row">
                    <th scope="row" className="py-1 pr-2 text-left font-medium">{r.label}</th>
                    <td className="py-1 pr-2 tabular-nums">{r.nPaths.toLocaleString('en-US')}</td>
                    <td className="py-1 pr-2 tabular-nums">{num(r.mean, 2)}</td>
                    <td className="py-1 pr-2 tabular-nums">{num(r.se)}</td>
                    <td className="py-1 tabular-nums" data-testid={`vr-${r.key}`}>{r.vr === null ? '—' : `${r.vr.toFixed(2)}×`}{r.key === 'pseudo' ? ' (baseline)' : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {series.length > 0 && <CompareChart series={series} />}
      </div>
    </section>
  )
}

function SeedStability({ base }: { base: SimRequest }) {
  const runs = useSequentialRuns()
  const [n, setN] = useState<number | null>(DEFAULT_SMALL_N)
  const [k, setK] = useState<number | null>(SEED_DEFAULT)
  const nOk = n != null && Number.isFinite(n) && n >= 256 && n <= 100000
  const kOk = k != null && Number.isInteger(k) && k >= SEED_MIN && k <= SEED_MAX
  const specs = useMemo(() => (nOk && kOk ? seedRequests(base, k!, n!) : []), [base, k, n, nOk, kOk])
  const done = Object.values(runs.results)
  const seeds = Object.keys(runs.results).map((s) => Number(s.replace('seed-', '')))
  const metrics = useMemo(() => seedMetrics(done), [runs.results]) // eslint-disable-line react-hooks/exhaustive-deps
  const running = runs.status === 'running'

  return (
    <section className={box} aria-label="Seed stability" data-testid="seed-section">
      <h3 className="text-sm font-semibold">Seed stability</h3>
      <p className="mb-2 text-xs" style={{ color: 'var(--text-dim)' }}>
        Re-runs the same request with {SEED_MIN}–{SEED_MAX} consecutive seeds starting at seed {base.seed ?? 42}. A large coefficient of variation means the number depends on the seed, not the model.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <NumberField label="Seeds (K)" value={k} onChange={setK} min={SEED_MIN} max={SEED_MAX} step={1} />
        <NumberField label="Paths per run" value={n} onChange={setN} min={256} max={100000} step={256} />
        <button type="button" className={btn} style={{ color: 'var(--accent)' }} disabled={running || specs.length === 0} onClick={() => void runs.start(specs)}>
          Run seed sweep
        </button>
      </div>
      <div className="mt-2 grid gap-2">
        <RunStatus runs={runs} label="Seed sweep" />
        {done.length > 0 && (
          <>
            <SeedChart seeds={seeds} metrics={metrics} />
            <div className="overflow-x-auto">
              <table className="w-full text-sm" data-testid="cv-table">
                <thead>
                  <tr className="text-left text-xs" style={{ color: 'var(--text-dim)' }}>
                    <th className="py-1 pr-2">Metric</th><th className="py-1 pr-2">Seeds</th><th className="py-1 pr-2">Mean</th><th className="py-1 pr-2">Std dev</th><th className="py-1">CV (sd / |mean|)</th>
                  </tr>
                </thead>
                <tbody>
                  {metrics.map((m) => {
                    const s = spread(m.values)
                    const pctFmt = m.key !== 'mean_terminal'
                    const f = (v: number) => (pctFmt ? `${(v * 100).toFixed(2)}%` : v.toFixed(2))
                    return (
                      <tr key={m.key} data-testid="cv-row">
                        <th scope="row" className="py-1 pr-2 text-left font-medium">{m.label}</th>
                        <td className="py-1 pr-2 tabular-nums">{s.n}</td>
                        <td className="py-1 pr-2 tabular-nums">{Number.isFinite(s.mean) ? f(s.mean) : '—'}</td>
                        <td className="py-1 pr-2 tabular-nums">{Number.isFinite(s.sd) ? f(s.sd) : '—'}</td>
                        <td className="py-1 tabular-nums" data-testid={`cv-${m.key}`}>{s.cv === null ? '—' : `${(s.cv * 100).toFixed(2)}%`}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </section>
  )
}

export default function ConvergenceView() {
  const lastSim = useResultStore((s) => s.lastSim)
  const engines = useEngines()
  if (!lastSim) {
    return (
      <EmptyState
        title="No simulation yet"
        hint="The Convergence view diagnoses the last run from the Simulate view. Run a simulation first."
        action={
          <button type="button" className="glass cursor-pointer px-3 py-1 text-sm" style={{ color: 'var(--accent)' }} onClick={() => { location.hash = '#/simulate' }}>
            Go to Simulate
          </button>
        }
      />
    )
  }
  const base = lastSim.request as SimRequest
  const info = engines.find((e) => e.name === lastSim.engine)
  const conv = lastSim.convergence ?? []
  return (
    <div className="flex flex-col gap-3" data-testid="convergence-view">
      {lastSim.data.is_sample && (
        <div role="alert" className="rounded-lg px-3 py-2 text-sm font-bold tracking-wider" style={{ background: 'var(--c1)', color: '#000' }}>
          SAMPLE DATA — synthetic series, not real market prices
        </div>
      )}
      <section className={box} aria-label="Standard error against n_paths">
        <h3 className="text-sm font-semibold">Std error vs n_paths ({lastSim.data.symbol}, {lastSim.engine}, {lastSim.n_paths.toLocaleString('en-US')} paths)</h3>
        <p className="mb-2 text-xs" style={{ color: 'var(--text-dim)' }}>
          Standard error of the mean terminal price using the first n paths. Plain Monte Carlo falls on the dashed 1/√n line; a flatter curve means the paths are correlated.
        </p>
        {conv.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--text-dim)' }} data-testid="no-convergence">This run has no convergence data.</p>
        ) : (
          <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
            <SeChart points={conv} />
            <MeanBandChart points={conv} />
          </div>
        )}
      </section>
      <QmcVsMc base={base} engineInfo={info} />
      <SeedStability base={base} />
    </div>
  )
}
