import { useMemo, useState, type ReactNode } from 'react'
import { MetricCard, WarningList } from '../../components'
import type { BacktestResult } from '../../api/client'
import {
  BandsChart, CandleChart, EquityChart, MonthlyHeatmap, PboGauge, PboHistogram, RollingSharpeChart, SharpeDistribution,
} from '../../charts/backtest/BacktestCharts'
import { headlineLabel, pboZone } from '../../charts/backtest/figures'
import { sortQuantileKeys } from '../../charts/common'

type R = BacktestResult
type Num = number | null | undefined

export const fmtNum = (v: Num, d = 2): string => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(d))
export const fmtPct = (v: Num, d = 1): string => (v == null || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(d)}%`)
export const fmtSignedPct = (v: Num, d = 1): string => (v == null || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(d)}%`)
/** Drawdowns are positive loss fractions in the API; show them as negative percents. */
export const fmtDd = (v: Num, d = 1): string => (v == null || !Number.isFinite(v) ? '—' : v === 0 ? '0.0%' : `−${(v * 100).toFixed(d)}%`)


function Section({ title, children, testId, note }: { title: string; children: ReactNode; testId?: string; note?: ReactNode }) {
  return (
    <section className="glass grid gap-2 p-3" data-testid={testId}>
      <h2 className="text-base font-semibold">{title}</h2>
      {note}
      {children}
    </section>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid gap-2">
      <h3 className="text-sm font-semibold" style={{ color: 'var(--text-dim)' }}>
        {title}
      </h3>
      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
        {children}
      </div>
    </div>
  )
}

const N_TRIALS_HELP =
  'n_trials has three meanings. Request: the number you typed, trials tried elsewhere. Logged: distinct configs the trial log holds for this symbol and strategy. DSR count: the larger of the two, which is what the deflated Sharpe uses.'

export function MetricGrid({ r }: { r: R }) {
  const m = r.metrics
  const dsrWarn = r.warnings.find((w) => /deflated|dsr/i.test(w))
  const minTrl = m.min_track_record_length
  const trlShort = minTrl != null && Number.isFinite(minTrl) && minTrl > m.n_obs
  return (
    <div className="grid gap-4" data-testid="metric-grid">
      <Group title="Return">
        <MetricCard label="CAGR" value={fmtSignedPct(m.cagr)} help="Compound annual growth rate of the equity curve." />
        <MetricCard label="Net return" value={fmtSignedPct(m.net_return)} help="Total return over the period after all costs." />
        <MetricCard label="Gross return" value={fmtSignedPct(m.gross_return)} help="Total return before costs." />
        <MetricCard label="Total costs" value={fmtPct(m.total_costs, 2)} help="Equity lost to commission, slippage, spread, impact, borrow and funding." />
        <MetricCard label="Alpha (annual)" value={fmtSignedPct(m.alpha)} help="Annualised return not explained by the benchmark." />
        <MetricCard label="Beta" value={fmtNum(m.beta)} help="Sensitivity of strategy returns to benchmark returns." />
      </Group>
      <Group title="Risk">
        <MetricCard label="Volatility" value={fmtPct(m.volatility)} help="Annualised standard deviation of strategy returns." />
        <MetricCard label="Sharpe" value={fmtNum(m.sharpe)} help="Annualised excess return per unit of volatility, net of the risk-free rate." />
        <MetricCard label="Sortino" value={fmtNum(m.sortino)} help="Like Sharpe but penalises only downside volatility." />
        <MetricCard label="Calmar" value={fmtNum(m.calmar)} help="CAGR divided by the maximum drawdown." />
        <MetricCard label="Max drawdown" value={fmtDd(m.max_drawdown)} help="Deepest peak-to-trough fall of the equity curve." />
        <MetricCard label="Max DD duration" value={m.max_drawdown_duration_days == null ? null : String(m.max_drawdown_duration_days)} unit="days" help="Longest time spent below a previous equity high." />
        <MetricCard label="Ulcer index" value={fmtNum(m.ulcer_index, 3)} help="Root-mean-square drawdown: rewards shallow, short drawdowns." />
        <MetricCard label="Skew" value={fmtNum(m.skew)} help="Asymmetry of returns; negative means a fatter left tail." />
        <MetricCard label="Kurtosis" value={fmtNum(m.kurtosis)} help="Tail weight of returns (normal = 3)." />
      </Group>
      <Group title="Trades">
        <MetricCard label="Trades" value={String(m.n_trades)} help="Number of completed round trips." />
        <MetricCard label="Win rate" value={fmtPct(m.win_rate)} help="Share of trades with a positive net return." />
        <MetricCard label="Profit factor" value={fmtNum(m.profit_factor)} help="Gross profit divided by gross loss across trades." />
        <MetricCard label="Expectancy" value={fmtSignedPct(m.expectancy, 2)} help="Mean net return per trade." />
        <MetricCard label="Turnover" value={fmtNum(m.turnover)} help="Annualised one-way turnover (1.0 = the whole book traded once a year)." />
        <MetricCard label="Exposure" value={fmtPct(m.exposure)} help="Fraction of bars with a position open." />
      </Group>
      <Group title="Overfitting">
        <MetricCard label="PSR" value={fmtPct(m.probabilistic_sharpe)} help="Probabilistic Sharpe: chance the true Sharpe exceeds 0, given sample length, skew and kurtosis." />
        <div>
          <MetricCard
            label="DSR"
            value={m.deflated_sharpe == null ? null : fmtPct(m.deflated_sharpe)}
            help="Deflated Sharpe: PSR corrected for how many configurations were tried (selection bias)."
          />
          {m.deflated_sharpe == null && (
            <p className="mt-1 text-xs" style={{ color: 'var(--c1)' }} data-testid="dsr-note">
              {dsrWarn ?? 'Deflated Sharpe is undefined for this run (not enough trials or observations).'}
            </p>
          )}
        </div>
        <div>
          <MetricCard
            label="MinTRL (bars)"
            value={minTrl == null || !Number.isFinite(minTrl) ? null : `${Math.ceil(minTrl)} vs ${m.n_obs} obs`}
            help="Minimum track record length: bars needed before the Sharpe is statistically distinguishable from 0, compared with the bars you have (n_obs)."
          />
          {minTrl != null && Number.isFinite(minTrl) && (
            <p className="mt-1 text-xs" style={{ color: trlShort ? 'var(--c1)' : 'var(--text-dim)' }} data-testid="mintrl-note">
              {trlShort ? '⚠ Track record too short' : '✓ Track record long enough'}
            </p>
          )}
        </div>
        <MetricCard label="PBO" value={m.pbo == null ? null : `${m.pbo.toFixed(2)} (${pboZone(m.pbo)?.label ?? ''})`} help="Probability of backtest overfitting: how often the in-sample winner ranks below median out of sample (CV modes only)." />
        <MetricCard label="n_trials (DSR input)" value={String(m.n_trials)} help={N_TRIALS_HELP} />
        <MetricCard label="n_trials logged" value={String(r.n_trials_logged)} help={N_TRIALS_HELP} />
        <MetricCard label="Observations" value={String(m.n_obs)} help="Number of return bars the metrics are computed from." />
      </Group>
      <details className="text-xs" style={{ color: 'var(--text-dim)' }}>
        <summary className="cursor-pointer">What do the three n_trials numbers mean?</summary>
        <ul className="mt-1 list-disc pl-5" data-testid="ntrials-explain">
          <li>Request: the n_trials you entered, trials tried elsewhere.</li>
          <li>Logged: distinct configs the trial log holds for this symbol and strategy ({r.n_trials_logged}).</li>
          <li>DSR count: what the deflated Sharpe used ({m.n_trials}), the larger of the two.</li>
        </ul>
      </details>
    </div>
  )
}

// ---------------------------------------------------------------- folds
const ROW_H = 40
const VIEW_H = 400
const OVERSCAN = 6
const day = (d: string) => Date.parse(d)

function MiniTimeline({ f, lo, hi }: { f: R['folds'][number]; lo: number; hi: number }) {
  const span = Math.max(1, hi - lo)
  const x = (d: string) => ((day(d) - lo) / span) * 160
  const ranges = f.train_ranges.length > 0 ? f.train_ranges : [[f.train_start, f.train_end] as [string, string]]
  return (
    <svg viewBox="0 0 160 14" width="160" height="14" role="img" aria-label={`Train ${ranges.map((q) => `${q[0]} to ${q[1]}`).join(', ')}; test ${f.test_start} to ${f.test_end}`} data-testid="mini-timeline">
      <line x1="0" x2="160" y1="7" y2="7" stroke="var(--panel-border)" strokeWidth="1" />
      {ranges.map((q, i) => (
        <rect key={i} data-kind="train" x={x(q[0])} y="3" width={Math.max(1.5, x(q[1]) - x(q[0]))} height="8" fill="var(--c5)" />
      ))}
      <rect data-kind="test" x={x(f.test_start)} y="1" width={Math.max(2.5, x(f.test_end) - x(f.test_start))} height="12" fill="var(--c1)" stroke="var(--text)" strokeWidth="1" />
    </svg>
  )
}

const paramText = (p: Record<string, unknown>) => {
  const e = Object.entries(p)
  return e.length === 0 ? '—' : e.map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(' ')
}

export function FoldsTable({ folds }: { folds: R['folds'] }) {
  const [top, setTop] = useState(0)
  const { lo, hi } = useMemo(() => {
    let a = Infinity
    let b = -Infinity
    for (const f of folds) {
      a = Math.min(a, day(f.train_start), day(f.test_start))
      b = Math.max(b, day(f.train_end), day(f.test_end))
    }
    return { lo: a, hi: b }
  }, [folds])
  if (folds.length === 0) return <p className="text-sm" style={{ color: 'var(--text-dim)' }}>No folds for this mode.</p>
  const first = Math.max(0, Math.floor(top / ROW_H) - OVERSCAN)
  const last = Math.min(folds.length, Math.ceil((top + VIEW_H) / ROW_H) + OVERSCAN)
  const cols = '44px 170px 150px minmax(120px,1fr) 70px 80px'
  return (
    <div role="table" aria-label="Folds" aria-rowcount={folds.length + 1} className="overflow-x-auto">
      <div style={{ minWidth: 640 }}>
        <div role="row" className="grid gap-2 px-2 pb-1 text-xs font-semibold" style={{ gridTemplateColumns: cols, color: 'var(--text-dim)' }}>
          <span role="columnheader">Fold</span>
          <span role="columnheader">Train (blue) / test (orange)</span>
          <span role="columnheader">Test range</span>
          <span role="columnheader">Params</span>
          <span role="columnheader">Sharpe</span>
          <span role="columnheader">Net return</span>
        </div>
        <div style={{ height: Math.min(VIEW_H, folds.length * ROW_H), overflowY: 'auto' }} onScroll={(e) => setTop(e.currentTarget.scrollTop)} data-testid="folds-scroll" tabIndex={0} aria-label="Folds list, scrollable">
          <div style={{ height: folds.length * ROW_H, position: 'relative' }}>
            {folds.slice(first, last).map((f, i) => (
              <div
                key={f.fold}
                role="row"
                aria-rowindex={first + i + 2}
                className="grid items-center gap-2 px-2 text-sm"
                style={{ gridTemplateColumns: cols, position: 'absolute', top: (first + i) * ROW_H, height: ROW_H, left: 0, right: 0, borderTop: '1px solid var(--panel-border)' }}
              >
                <span role="cell">{f.fold}</span>
                <span role="cell">
                  <MiniTimeline f={f} lo={lo} hi={hi} />
                </span>
                <span role="cell" className="text-xs">
                  {f.test_start} to {f.test_end}
                  {f.test_groups.length > 0 && <span style={{ color: 'var(--text-dim)' }}> (groups {f.test_groups.join(',')})</span>}
                </span>
                <span role="cell" className="truncate text-xs" title={paramText(f.params)}>
                  {paramText(f.params)}
                </span>
                <span role="cell">{fmtNum(f.sharpe)}</span>
                <span role="cell">{fmtSignedPct(f.net_return)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

export function StressTable({ rows }: { rows: R['stress'] }) {
  if (rows.length === 0) return <p className="text-sm" style={{ color: 'var(--text-dim)' }}>No stress windows overlap the data.</p>
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" aria-label="Stress windows">
        <thead>
          <tr className="text-left text-xs" style={{ color: 'var(--text-dim)' }}>
            <th scope="col">Window</th>
            <th scope="col">Dates</th>
            <th scope="col">Strategy return</th>
            <th scope="col">Benchmark return</th>
            <th scope="col">Max drawdown</th>
            <th scope="col">Bars</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((w) => (
            <tr key={w.name} style={{ borderTop: '1px solid var(--panel-border)' }}>
              <th scope="row" className="text-left font-normal">{w.name}</th>
              <td className="text-xs">{w.start} to {w.end}</td>
              <td>{fmtSignedPct(w.strategy_return)}</td>
              <td>{fmtSignedPct(w.benchmark_return)}</td>
              <td>{fmtDd(w.max_drawdown)}</td>
              <td>{w.n_bars}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Risk({ r }: { r: R }) {
  const keys = sortQuantileKeys(Object.keys(r.drawdown_quantiles))
  return (
    <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }} data-testid="mc-risk">
      <MetricCard label="Ruin probability" value={r.ruin_probability == null ? null : fmtPct(r.ruin_probability)} help="Share of simulated paths whose drawdown reached the ruin threshold." />
      {keys.map((k) => (
        <MetricCard key={k} label={`Max drawdown ${k}`} value={fmtDd(r.drawdown_quantiles[k])} help={`The ${k} quantile of the maximum drawdown across simulated paths.`} />
      ))}
    </div>
  )
}

export default function Results({ r }: { r: R }) {
  const nPaths = r.sharpe_distribution_kind === 'cpcv_paths' ? r.sharpe_distribution.length : null
  const headline = headlineLabel(r.mode, nPaths)
  const hasBands = r.equity_band_x.length > 0
  const hasDist = r.sharpe_distribution.length > 0
  const hasPbo = r.metrics.pbo != null || r.pbo_logits.length > 0
  const hasRisk = r.ruin_probability != null || Object.keys(r.drawdown_quantiles).length > 0
  const warnings = [...new Set([...(r.data.warnings ?? []), ...r.warnings])]
  return (
    <div className="grid gap-3" data-testid="bt-results">
      {r.data.is_sample && (
        <div role="alert" data-testid="sample-banner" className="rounded-lg px-3 py-2 text-sm font-bold" style={{ background: 'var(--c1)', color: '#000' }}>
          SAMPLE data: synthetic, not a real market history.
        </div>
      )}
      {r.mode === 'split' && (
        <div role="alert" data-testid="split-result-warning" className="rounded-lg px-3 py-2 text-sm font-semibold" style={{ border: '1px solid var(--c1)', color: 'var(--c1)' }}>
          ⚠ Single train/test split. Least trustworthy: one lucky split proves nothing.
        </div>
      )}
      <WarningList warnings={warnings} defaultOpen />
      <p className="text-sm" data-testid="headline-period">
        <strong>Headline period:</strong> {headline}. {r.data.symbol} · {r.strategy} · {r.mode} · {r.data.n_bars} bars ({r.data.first} to {r.data.last}).
      </p>
      <Section title="Metrics" testId="sec-metrics">
        <MetricGrid r={r} />
      </Section>
      <Section title="Equity and drawdown" testId="sec-equity" note={<p className="text-xs" style={{ color: 'var(--text-dim)' }}>{headline}</p>}>
        <EquityChart result={r} title={headline} />
      </Section>
      <Section title="Price and trades" testId="sec-candles">
        <CandleChart result={r} />
      </Section>
      <Section title="Monthly returns" testId="sec-monthly">
        <MonthlyHeatmap result={r} />
      </Section>
      <Section title="Rolling Sharpe" testId="sec-rolling">
        <RollingSharpeChart result={r} />
      </Section>
      {hasPbo && (
        <Section title="Probability of backtest overfitting" testId="sec-pbo">
          <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
            <PboGauge pbo={r.metrics.pbo} />
            <PboHistogram result={r} />
          </div>
        </Section>
      )}
      {hasDist && (
        <Section title="Sharpe distribution" testId="sec-dist">
          <SharpeDistribution result={r} />
        </Section>
      )}
      {(hasBands || hasRisk) && (
        <Section title="Monte Carlo / bootstrap paths" testId="sec-bands">
          {hasBands && <BandsChart result={r} />}
          {hasRisk && <Risk r={r} />}
        </Section>
      )}
      {r.folds.length > 0 && (
        <Section title={`Folds (${r.folds.length})`} testId="sec-folds">
          <FoldsTable folds={r.folds} />
        </Section>
      )}
      {r.stress.length > 0 && (
        <Section title="Stress windows" testId="sec-stress">
          <StressTable rows={r.stress} />
        </Section>
      )}
      <p className="text-xs" style={{ color: 'var(--text-dim)' }}>
        Research and education tool, not investment advice. Run {r.run_id}, {Math.round(r.runtime_ms)} ms.
      </p>
    </div>
  )
}
