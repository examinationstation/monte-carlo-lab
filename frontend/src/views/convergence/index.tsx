import { useMemo, useState, type ReactNode } from 'react'
import { ArrowRight, CircleSlash, Dices, Gauge, Layers, Play, Repeat2, Ruler, Sigma, Sparkles, Target, TrendingDown } from 'lucide-react'
import type { EngineInfo, SimRequest, SimResult } from '../../api/client'
import {
  Advanced, Button, CheckField, ChartCard, ControlCard, EmptyState, ErrorState, FormSection, InfoTip, JobProgress, Notice, NumberField, PageHeader, SampleBadge, Section, StatGrid, StatTile,
} from '../../components'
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

/** Plain-English explanations of every metric on this page. */
const HELP = {
  paths: 'How many random futures the simulation drew. More paths means a steadier answer.',
  mean: 'The average terminal price over all simulated paths. It is an estimate, and the standard error says how precise it is.',
  se: 'Standard error: how far this average could be from the model’s true average, purely because only a finite number of paths was drawn. It shrinks like 1/√n: four times the paths halves it.',
  band: 'Two standard errors either side of the mean. The true model average is inside this band about 95 times in 100.',
  rel: 'Standard error as a share of the mean. Under 1% means the average is pinned down tightly.',
  vr: 'Variance-reduction factor: Var(pseudo-random) / Var(this method), from each run’s own standard error. 4× means the same precision needs a quarter of the paths. For QMC and antithetic runs that standard error treats paths as independent, so read it as indicative.',
  cv: 'Coefficient of variation: standard deviation across seeds divided by the absolute mean. A large value means the number depends on the random seed, not the model.',
  sd: 'Sample standard deviation of the metric across the different seeds.',
}

const Th = ({ children, help }: { children: ReactNode; help?: string }) => (
  <th className="whitespace-nowrap py-2 pr-3 text-left text-xs font-semibold text-muted">
    <span className="inline-flex items-center gap-1">
      {children}
      {help && <InfoTip text={help} />}
    </span>
  </th>
)

function RunStatus({ runs, label }: { runs: SequentialRuns; label: string }) {
  if (runs.status === 'running') {
    const { done, total } = runs.progress
    return <JobProgress label={label} pct={total ? (done / total) * 100 : null} stage={`run ${Math.min(done + 1, total)} of ${total}`} onCancel={runs.cancel} />
  }
  if (runs.status === 'cancelled') {
    return <Notice icon={CircleSlash}>Cancelled ({runs.progress.done} of {runs.progress.total} runs finished).</Notice>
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
  const best = rows.reduce<CompareRow | null>((a, r) => (r.key !== 'pseudo' && r.vr !== null && (a === null || r.vr > (a.vr ?? 0)) ? r : a), null)

  return (
    <Section id="convergence-qmc" title="QMC vs MC" reveal={false}>
    <section className="grid min-w-0 gap-4" aria-label="QMC versus MC" data-testid="qmc-section">
      <ControlCard
        title="QMC vs MC"
        icon={Dices}
        ariaLabel="QMC versus MC controls"
        description={
          <span className="inline-flex flex-wrap items-center gap-1">
            Re-runs {base.data.symbol} ({base.engine ?? 'gbm'}, {base.horizon_days ?? 252} days) with fewer paths, three ways.
            <InfoTip text="The variance-reduction factor is Var(pseudo) / Var(variant) of the mean terminal price, from each run's own reported std error. For QMC and antithetic runs that std error treats the paths as independent, so it can misstate their true error: read the factor as indicative." />
          </span>
        }
        onSubmit={go}
        actions={
          <Button type="submit" variant="primary" icon={Play} disabled={running || !nOk} loading={running}>
            Run comparison
          </Button>
        }
      >
        <FormSection title="Method" icon={Sparkles} help="Pseudo-random is the plain baseline. Antithetic pairs every path with its mirror image. QMC (Sobol) spreads the random numbers evenly instead of at random.">
          <NumberField label="Paths per run" value={n} onChange={setN} min={256} max={100000} step="any" hint="Default 4096 (QMC rounds up to a power of 2)" help={HELP.paths} />
        </FormSection>
        <Advanced persistKey="convergence-qmc" hint="Antithetic, QMC">
          <div className="grid min-w-0 gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))' }}>
            <CheckField label={`Antithetic${supportsAnti ? '' : ' (not supported by this engine)'}`} checked={supportsAnti && useAnti} disabled={!supportsAnti} onChange={setUseAnti} help="Each random draw is paired with its opposite, which cancels some of the noise." />
            <CheckField label={`QMC${supportsQmc ? '' : ' (not supported by this engine)'}`} checked={supportsQmc && useQmc} disabled={!supportsQmc} onChange={setUseQmc} help="Quasi-Monte Carlo uses a Sobol sequence that fills the space evenly, so it often converges faster than random draws." />
          </div>
        </Advanced>
      </ControlCard>
      <RunStatus runs={runs} label="Comparison" />
      {rows.length > 0 && (
        <StatGrid>
          <StatTile label="Methods compared" value={rows.length} icon={Layers} tone="accent" help="How many of the three methods ran." />
          <StatTile
            label="Best variance reduction"
            value={best?.vr ?? null}
            format={(v) => `${v.toFixed(2)}×`}
            icon={TrendingDown}
            tone="up"
            hint={best ? best.label : 'Run antithetic or QMC to see it'}
            help={HELP.vr}
          />
        </StatGrid>
      )}
      {rows.length > 0 && (
        <ChartCard title="Method table" subtitle="Same engine and paths, three ways of drawing." icon={Ruler} fullscreenable={false} info={HELP.vr}>
          <div className="max-w-full overflow-x-auto">
            <table className="num w-full text-sm" data-testid="compare-table">
              <thead>
                <tr className="border-b border-line">
                  <Th>Method</Th><Th help={HELP.paths}>Paths</Th><Th help={HELP.mean}>Mean terminal</Th><Th help={HELP.se}>Std error</Th><Th help={HELP.vr}>Variance reduction</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key} data-testid="compare-row" className="border-t border-line">
                    <th scope="row" className="py-2 pr-3 text-left font-medium">{r.label}</th>
                    <td className="py-2 pr-3">{r.nPaths.toLocaleString('en-US')}</td>
                    <td className="py-2 pr-3">{num(r.mean, 2)}</td>
                    <td className="py-2 pr-3">{num(r.se)}</td>
                    <td className="py-2" data-testid={`vr-${r.key}`}>{r.vr === null ? '—' : `${r.vr.toFixed(2)}×`}{r.key === 'pseudo' ? ' (baseline)' : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ChartCard>
      )}
      {series.length > 0 && (
        <ChartCard
          title="Std error by method"
          subtitle="Lower is better."
          info="Each line is the standard error of the mean terminal price against the number of paths used. The method whose line sits lowest is the most precise for the same work."
          icon={TrendingDown}
          height={340}
        >
          {({ height }) => <CompareChart series={series} height={height} />}
        </ChartCard>
      )}
    </section>
    </Section>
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
  const spreads = metrics.map((m) => ({ m, s: spread(m.values) }))
  const worst = spreads.reduce<(typeof spreads)[number] | null>((a, x) => (x.s.cv !== null && (a === null || x.s.cv > (a.s.cv ?? 0)) ? x : a), null)

  return (
    <Section id="convergence-seeds" title="Seed stability" reveal={false}>
    <section className="grid min-w-0 gap-4" aria-label="Seed stability" data-testid="seed-section">
      <ControlCard
        title="Seed stability"
        icon={Repeat2}
        ariaLabel="Seed stability controls"
        description={
          <span className="inline-flex flex-wrap items-center gap-1">
            Same request, {SEED_MIN}–{SEED_MAX} consecutive seeds from {base.seed ?? 42}.
            <InfoTip text="A large coefficient of variation means the number depends on the seed, not the model." />
          </span>
        }
        onSubmit={() => void runs.start(specs)}
        actions={
          <Button type="submit" variant="primary" icon={Play} disabled={running || specs.length === 0} loading={running}>
            Run seed sweep
          </Button>
        }
      >
        <FormSection title="Sweep" icon={Dices} help="The same simulation is repeated with different random seeds. If the answer barely moves, it is stable.">
          <NumberField label="Seeds (K)" value={k} onChange={setK} min={SEED_MIN} max={SEED_MAX} step={1} help="How many different seeds to try (3 to 10)." />
          <NumberField label="Paths per run" value={n} onChange={setN} min={256} max={100000} step="any" help={HELP.paths} />
        </FormSection>
      </ControlCard>
      <RunStatus runs={runs} label="Seed sweep" />
      {done.length > 0 && (
        <>
          <StatGrid>
            <StatTile label="Seeds run" value={done.length} icon={Repeat2} tone="accent" countUp help="How many seeds finished." />
            <StatTile
              label="Least stable metric"
              value={worst?.m.label ?? null}
              icon={Gauge}
              tone="warn"
              hint={worst?.s.cv != null ? `CV ${(worst.s.cv * 100).toFixed(2)}%` : undefined}
              help={HELP.cv}
            />
          </StatGrid>
          <ChartCard title="Spread across seeds" subtitle="Each dot is one seed; the box shows the middle half." icon={Sigma} info="Tight boxes mean the answer does not depend on the seed. Wide boxes mean you need more paths." height={340}>
            {({ height }) => <SeedChart seeds={seeds} metrics={metrics} height={height} />}
          </ChartCard>
          <ChartCard title="Stability table" subtitle="Mean, spread and coefficient of variation per metric." icon={Ruler} fullscreenable={false} info={HELP.cv}>
            <div className="max-w-full overflow-x-auto">
              <table className="num w-full text-sm" data-testid="cv-table">
                <thead>
                  <tr className="border-b border-line">
                    <Th>Metric</Th><Th>Seeds</Th><Th>Mean</Th><Th help={HELP.sd}>Std dev</Th><Th help={HELP.cv}>CV (sd / |mean|)</Th>
                  </tr>
                </thead>
                <tbody>
                  {spreads.map(({ m, s }) => {
                    const pctFmt = m.key !== 'mean_terminal'
                    const f = (v: number) => (pctFmt ? `${(v * 100).toFixed(2)}%` : v.toFixed(2))
                    return (
                      <tr key={m.key} data-testid="cv-row" className="border-t border-line">
                        <th scope="row" className="py-2 pr-3 text-left font-medium">{m.label}</th>
                        <td className="py-2 pr-3">{s.n}</td>
                        <td className="py-2 pr-3">{Number.isFinite(s.mean) ? f(s.mean) : '—'}</td>
                        <td className="py-2 pr-3">{Number.isFinite(s.sd) ? f(s.sd) : '—'}</td>
                        <td className="py-2" data-testid={`cv-${m.key}`}>{s.cv === null ? '—' : `${(s.cv * 100).toFixed(2)}%`}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </ChartCard>
        </>
      )}
    </section>
    </Section>
  )
}

export default function ConvergenceView() {
  const lastSim = useResultStore((s) => s.lastSim)
  const engines = useEngines()
  if (!lastSim) {
    return (
      <div className="grid min-w-0 gap-5" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
        <PageHeader view="convergence" />
        <EmptyState
          icon={Layers}
          title="No simulation yet"
          hint="Diagnoses your last simulation. Run one first."
          actions={[{ label: 'Go to Simulate', icon: ArrowRight, onClick: () => { location.hash = '#/simulate' } }]}
        />
      </div>
    )
  }
  const base = lastSim.request as SimRequest
  const info = engines.find((e) => e.name === lastSim.engine)
  const conv = lastSim.convergence ?? []
  const se = tailStdError(conv)
  const mean = tailMean(conv)
  const lastN = conv.length ? conv.reduce((a, b) => (b.n >= a.n ? b : a)).n : null
  return (
    <div className="grid min-w-0 gap-5" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }} data-testid="convergence-view">
      <PageHeader view="convergence" chips={lastSim.data.is_sample ? <SampleBadge /> : undefined} />
      {lastSim.data.is_sample && (
        <div role="alert" className="glass px-4 py-2 text-sm font-bold tracking-wider text-warn" style={{ borderColor: 'color-mix(in srgb, var(--warn) 45%, transparent)' }}>
          SAMPLE DATA — synthetic series, not real market prices
        </div>
      )}
      <Section id="convergence-key" title="Key numbers" reveal={false} className="grid min-w-0 gap-5">
      {conv.length > 0 && (
        <StatGrid>
          <StatTile label="Paths simulated" value={lastN} icon={Layers} tone="accent" countUp format={(v) => Math.round(v).toLocaleString('en-US')} help={HELP.paths} />
          <StatTile label="Mean terminal price" value={mean} icon={Target} format={(v) => v.toFixed(2)} help={HELP.mean} />
          <StatTile label="Std error" value={se} icon={Ruler} tone="info" format={(v) => v.toPrecision(3)} help={HELP.se} />
          <StatTile
            label="Relative std error"
            value={se !== null && mean ? (se / Math.abs(mean)) * 100 : null}
            format={(v) => `${v.toFixed(3)}%`}
            icon={Gauge}
            tone={se !== null && mean && se / Math.abs(mean) < 0.01 ? 'up' : 'warn'}
            help={HELP.rel}
          />
        </StatGrid>
      )}
      </Section>
      <Section id="convergence-charts" title="Convergence charts" reveal={false}>
      <section className="grid min-w-0 gap-4" aria-label="Standard error against n_paths">
        {conv.length === 0 ? (
          <div className="glass p-5">
            <p className="text-sm text-muted" data-testid="no-convergence">This run has no convergence data.</p>
          </div>
        ) : (
          <div className="grid min-w-0 gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))' }}>
            <ChartCard
              title={`Std error vs n_paths (${lastSim.data.symbol}, ${lastSim.engine}, ${lastSim.n_paths.toLocaleString('en-US')} paths)`}
              subtitle="Std error using the first n paths; dashed line is 1/√n."
              info={`${HELP.se} Plain Monte Carlo falls on the dashed 1/√n line; a flatter curve means the paths are correlated.`}
              icon={TrendingDown}
              isSample={lastSim.data.is_sample}
              height={340}
            >
              {({ height }) => <SeChart points={conv} height={height} />}
            </ChartCard>
            <ChartCard
              title="Mean terminal price with a 2 SE band"
              subtitle="The band should tighten as paths are added."
              info={HELP.band}
              icon={Target}
              isSample={lastSim.data.is_sample}
              height={340}
            >
              {({ height }) => <MeanBandChart points={conv} height={height} />}
            </ChartCard>
          </div>
        )}
      </section>
      </Section>
      <QmcVsMc base={base} engineInfo={info} />
      <SeedStability base={base} />
    </div>
  )
}
