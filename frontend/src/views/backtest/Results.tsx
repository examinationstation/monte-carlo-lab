import {
  Activity, BarChart3, CalendarDays, ChartCandlestick, Flag, Flame, Gauge, Layers, Percent, Repeat, Scale,
  Sigma, Timer, TrendingDown, TrendingUp, Wallet, Hourglass, Coins, Waves, Ruler, Hash, ScanSearch, Skull, TriangleAlert, Sparkles, CircleCheck, Trophy, ArrowDownUp, Target, Table2,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import type { BacktestResult } from '../../api/client'
import { Card, ChartCard, Icon, Notice, SampleBadge, Section, StatCard, StatGrid, TableCard, WarningList, type StatCardProps } from '../../components'
import type { TableColumn } from '../../gallery/types'
import { MISSING, fmtRange, metricName, modeName, plainWords, strategyName } from '../../lib/words'
import { fmtInt, fmtNumber, fmtPct as fmtPercent } from '../../lib/format'
import {
  BandsCard, CandleChart, EquityChart, MonthlyHeatmap, PboGauge, PboHistogram, RollingSharpeChart, SharpeDistribution,
} from '../../charts/backtest/BacktestCharts'
import { headlineLabel, pboZone } from '../../charts/backtest/figures'
import { sortQuantileKeys } from '../../charts/common'
import { METRIC_HELP as H, N_TRIALS_HELP, paramLabel } from './catalog'

type R = BacktestResult
type Num = number | null | undefined

const fmtNum = (v: Num, d = 2): string => fmtNumber(v, { dp: d })
const fmtPct = (v: Num, d = 1): string => fmtPercent(v, { dp: d })
const fmtSignedPct = (v: Num, d = 1): string => fmtPercent(v, { dp: d, sign: 'always' })
/** Drawdowns are positive loss fractions in the API; show them as negative percents. */
const fmtDd = (v: Num, d = 1): string => fmtPercent(v == null ? v : -v, { dp: d })

/** Costs are a positive fraction in the API; like drawdowns they are a loss, so they show with a minus sign (returns are signed too). */
const fmtCost = (v: Num): string => fmtPercent(v == null ? v : -v, { dp: 2 })

/** Green for a positive number, red for a negative one, neutral when undefined or zero. */
const signTone = (v: Num): StatCardProps['tone'] => (v == null || !Number.isFinite(v) || v === 0 ? 'neutral' : v > 0 ? 'gain' : 'loss')

/** A metric tile (kept on the legacy `metric-card` test id). */
function Tile(p: StatCardProps) {
  return <StatCard testId="metric-card" {...p} />
}

/** Short full word description of a run for the gallery caption. */
const runLabel = (r: R) => `${strategyName(r.strategy)} with ${modeName(r.mode)}`

interface MetricEntry extends StatCardProps {
  group: 'Return' | 'Risk' | 'Trades' | 'Overfitting'
  /** The text shown for the value (also what the metrics table keeps). */
  text: string
}

/** Every metric as a tile description. The tiles and the metrics table both read this list, so they always agree. */
function metricEntries(r: R): MetricEntry[] {
  const m = r.metrics
  const dsrWarn = r.warnings.find((w) => /deflated|dsr/i.test(w))
  const minTrl = m.min_track_record_length
  const minTrlOk = minTrl != null && Number.isFinite(minTrl)
  const trlShort = minTrlOk && minTrl > m.n_obs
  const probTone = (v: Num): StatCardProps['tone'] => (v == null || !Number.isFinite(v) ? 'neutral' : v >= 0.95 ? 'gain' : v < 0.5 ? 'warning' : 'neutral')
  const pbo = pboZone(m.pbo)
  const e = (group: MetricEntry['group'], p: StatCardProps, text: string): MetricEntry => ({ group, ...p, text })
  const numText = (v: Num, f: (n: number) => string) => (v == null || !Number.isFinite(v) ? MISSING : f(v))
  return [
    e('Return', { label: metricName('cagr'), icon: TrendingUp, value: m.cagr, format: fmtSignedPct, tone: signTone(m.cagr), help: H.cagr, countUp: true }, fmtSignedPct(m.cagr)),
    e('Return', { label: metricName('net_return'), icon: Wallet, value: m.net_return, format: fmtSignedPct, tone: signTone(m.net_return), help: H.net_return, countUp: true }, fmtSignedPct(m.net_return)),
    e('Return', { label: metricName('gross_return'), icon: Coins, value: m.gross_return, format: fmtSignedPct, tone: signTone(m.gross_return), help: H.gross_return }, fmtSignedPct(m.gross_return)),
    e('Return', { label: metricName('total_costs'), icon: Percent, value: m.total_costs, format: fmtCost, help: H.total_costs }, fmtCost(m.total_costs)),
    e('Return', { label: 'Alpha per year', icon: Sparkles, value: m.alpha, format: fmtSignedPct, tone: signTone(m.alpha), help: H.alpha }, fmtSignedPct(m.alpha)),
    e('Return', { label: metricName('beta'), icon: ArrowDownUp, value: m.beta, format: fmtNum, help: H.beta }, fmtNum(m.beta)),
    e('Risk', { label: metricName('volatility'), icon: Activity, value: m.volatility, format: fmtPct, help: H.volatility }, fmtPct(m.volatility)),
    e('Risk', { label: metricName('sharpe'), icon: Gauge, value: m.sharpe, format: fmtNum, tone: signTone(m.sharpe), help: H.sharpe, countUp: true }, fmtNum(m.sharpe)),
    e('Risk', { label: metricName('sortino'), icon: Gauge, value: m.sortino, format: fmtNum, help: H.sortino }, fmtNum(m.sortino)),
    e('Risk', { label: metricName('calmar'), icon: Scale, value: m.calmar, format: fmtNum, help: H.calmar }, fmtNum(m.calmar)),
    e('Risk', { label: metricName('max_drawdown'), icon: TrendingDown, value: m.max_drawdown == null ? null : m.max_drawdown, format: fmtDd, tone: m.max_drawdown ? 'loss' : 'neutral', help: H.max_drawdown, countUp: true }, fmtDd(m.max_drawdown)),
    e('Risk', { label: metricName('max_dd_duration'), icon: Hourglass, value: m.max_drawdown_duration_days, unit: 'days', help: H.max_dd_duration }, numText(m.max_drawdown_duration_days, (v) => `${v} days`)),
    e('Risk', { label: metricName('ulcer_index'), icon: Waves, value: m.ulcer_index, format: (v) => fmtNum(v, 3), help: H.ulcer_index }, fmtNum(m.ulcer_index, 3)),
    e('Risk', { label: metricName('skew'), icon: Ruler, value: m.skew, format: fmtNum, help: H.skew }, fmtNum(m.skew)),
    e('Risk', { label: metricName('kurtosis'), icon: Sigma, value: m.kurtosis, format: fmtNum, help: H.kurtosis }, fmtNum(m.kurtosis)),
    e('Trades', { label: metricName('trades'), icon: Hash, value: m.n_trades, help: H.trades }, numText(m.n_trades, fmtInt)),
    e('Trades', { label: metricName('win_rate'), icon: Trophy, value: m.win_rate, format: fmtPct, help: H.win_rate }, fmtPct(m.win_rate)),
    e('Trades', { label: metricName('profit_factor'), icon: Scale, value: m.profit_factor, format: fmtNum, help: H.profit_factor }, fmtNum(m.profit_factor)),
    e('Trades', { label: metricName('expectancy'), icon: Target, value: m.expectancy, format: (v) => fmtSignedPct(v, 2), tone: signTone(m.expectancy), help: H.expectancy }, fmtSignedPct(m.expectancy, 2)),
    e('Trades', { label: metricName('turnover'), icon: Repeat, value: m.turnover, format: fmtNum, help: H.turnover }, fmtNum(m.turnover)),
    e('Trades', { label: metricName('exposure'), icon: Layers, value: m.exposure, format: fmtPct, help: H.exposure }, fmtPct(m.exposure)),
    e('Overfitting', { label: metricName('psr'), icon: Sigma, value: m.probabilistic_sharpe, format: fmtPct, tone: probTone(m.probabilistic_sharpe), help: H.psr, countUp: true }, fmtPct(m.probabilistic_sharpe)),
    e(
      'Overfitting',
      {
        label: metricName('deflated_sharpe'), icon: Sigma, value: m.deflated_sharpe == null ? null : m.deflated_sharpe, format: fmtPct, tone: probTone(m.deflated_sharpe), help: H.dsr, countUp: true,
        hint:
          m.deflated_sharpe == null ? (
            <span className="text-warning" data-testid="dsr-note">
              {dsrWarn ? plainWords(dsrWarn, false) : 'The Deflated Sharpe Ratio is undefined for this run (not enough trials or observations).'}
            </span>
          ) : undefined,
      },
      fmtPct(m.deflated_sharpe),
    ),
    e(
      'Overfitting',
      {
        label: `${metricName('min_trl')} (bars)`, icon: Timer, value: minTrlOk ? `${Math.ceil(minTrl)} vs ${m.n_obs} observations` : null,
        tone: minTrlOk ? (trlShort ? 'warning' : 'gain') : 'neutral', help: H.min_trl,
        hint: minTrlOk ? (
          <span className={trlShort ? 'text-warning' : ''} data-testid="mintrl-note">
            {trlShort ? '⚠ Track record too short' : '✓ Track record long enough'}
          </span>
        ) : undefined,
      },
      minTrlOk ? `${Math.ceil(minTrl)} vs ${m.n_obs} observations` : MISSING,
    ),
    e(
      'Overfitting',
      {
        label: metricName('pbo'), icon: ScanSearch, value: m.pbo == null ? null : `${fmtNum(m.pbo)} (${pbo?.label ?? ''})`,
        tone: pbo ? (pbo.key === 'low' ? 'gain' : pbo.key === 'moderate' ? 'warning' : 'loss') : 'neutral', help: H.pbo,
      },
      m.pbo == null ? MISSING : `${fmtNum(m.pbo)} (${pbo?.label ?? ''})`,
    ),
    e('Overfitting', { label: 'Number of Trials used by the Deflated Sharpe Ratio', icon: Hash, value: m.n_trials, help: N_TRIALS_HELP, nativeTitle: true }, numText(m.n_trials, fmtInt)),
    e('Overfitting', { label: 'Number of Trials Logged', icon: Hash, value: r.n_trials_logged, help: N_TRIALS_HELP, nativeTitle: true }, numText(r.n_trials_logged, fmtInt)),
    e('Overfitting', { label: metricName('n_obs'), icon: BarChart3, value: m.n_obs, help: H.n_obs }, numText(m.n_obs, fmtInt)),
  ]
}

/** The four headline metrics (by label); every other metric stays in the metrics table. */
const HEADLINE = [metricName('cagr'), metricName('max_drawdown'), metricName('sharpe'), metricName('pbo')]

/** Four headline cards above the full metrics table, plus the notes that go with the overfitting numbers. */
export function MetricGrid({ r }: { r: R }) {
  const entries = metricEntries(r)
  const cards = HEADLINE.map((l) => entries.find((x) => x.label === l)).filter((x): x is MetricEntry => x != null)
  const dsr = entries.find((x) => x.label === metricName('deflated_sharpe'))
  const trl = entries.find((x) => x.label.startsWith(metricName('min_trl')))
  return (
    <div className="grid min-w-0 gap-4" data-testid="metric-grid">
      <StatGrid cols={4}>
        {cards.map(({ group: _g, text: _t, ...tile }) => <Tile key={tile.label} {...tile} />)}
      </StatGrid>
      {(dsr?.hint != null || trl?.hint != null) && (
        <div className="grid gap-1 text-xs text-muted">
          {dsr?.hint}
          {trl?.hint}
        </div>
      )}
      <details className="text-xs text-muted">
        <summary className="cursor-pointer font-medium">About the trial counts</summary>
        <ul className="mt-1 list-disc pl-4" data-testid="ntrials-explain">
          <li>Request: the number of trials you entered, trials tried elsewhere.</li>
          <li>Logged: distinct configurations the trial log holds for this symbol and strategy ({r.n_trials_logged}).</li>
          <li>Deflated Sharpe count: what the Deflated Sharpe Ratio used ({r.metrics.n_trials}), the larger of the two.</li>
        </ul>
      </details>
    </div>
  )
}

/** The metrics as a table (what the tiles show), for the ledger and the gallery. */
function metricsTable(r: R): { columns: TableColumn[]; rows: Record<string, string>[] } {
  return {
    columns: [
      { key: 'group', label: 'Group' },
      { key: 'metric', label: 'Metric' },
      { key: 'value', label: 'Value', align: 'right' },
      { key: 'meaning', label: 'What it means' },
    ],
    rows: metricEntries(r).map((x) => ({ group: x.group, metric: x.label, value: x.text, meaning: x.help ?? '' })),
  }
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
    <svg viewBox="0 0 160 14" width="160" height="14" role="img" aria-label={`Train ${ranges.map((q) => fmtRange(q[0], q[1], 'short')).join(', ')}; test ${fmtRange(f.test_start, f.test_end, 'short')}`} data-testid="mini-timeline">
      <line x1="0" x2="160" y1="7" y2="7" stroke="var(--border)" strokeWidth="1" />
      {ranges.map((q, i) => (
        <rect key={i} data-kind="train" x={x(q[0])} y="3" width={Math.max(1.5, x(q[1]) - x(q[0]))} height="8" rx="2" fill="var(--c5)" />
      ))}
      <rect data-kind="test" x={x(f.test_start)} y="1" width={Math.max(2.5, x(f.test_end) - x(f.test_start))} height="12" rx="2" fill="var(--accent)" stroke="var(--text-1)" strokeWidth="1" />
    </svg>
  )
}

/** The parameters of a fold in words: "Fast Window 10, Slow Window 100". */
const paramText = (p: Record<string, unknown>) => {
  const e = Object.entries(p)
  return e.length === 0 ? MISSING : e.map(([k, v]) => `${paramLabel(k)} ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(', ')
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
  if (folds.length === 0) return <p className="text-sm text-muted">No folds for this mode.</p>
  const first = Math.max(0, Math.floor(top / ROW_H) - OVERSCAN)
  const last = Math.min(folds.length, Math.ceil((top + VIEW_H) / ROW_H) + OVERSCAN)
  const cols = '44px 170px 190px minmax(140px,1fr) 70px 90px'
  return (
    <div role="table" aria-label="Folds" aria-rowcount={folds.length + 1} className="ledger-wrap min-w-0 overflow-x-auto">
      <div style={{ minWidth: 700 }}>
        <div role="row" className="grid gap-2 px-3 py-2 text-xs font-semibold text-muted" style={{ gridTemplateColumns: cols }}>
          <span role="columnheader">Fold</span>
          <span role="columnheader">Train and test</span>
          <span role="columnheader">Test range</span>
          <span role="columnheader">Parameters</span>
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
                className="num grid items-center gap-2 px-3 text-sm"
                style={{ gridTemplateColumns: cols, position: 'absolute', top: (first + i) * ROW_H, height: ROW_H, left: 0, right: 0, borderTop: '1px solid var(--border)' }}
              >
                <span role="cell">{f.fold}</span>
                <span role="cell">
                  <MiniTimeline f={f} lo={lo} hi={hi} />
                </span>
                <span role="cell" className="text-xs">
                  {fmtRange(f.test_start, f.test_end, 'short')}
                  {f.test_groups.length > 0 && <span className="text-muted"> (groups {f.test_groups.join(', ')})</span>}
                </span>
                <span role="cell" className="truncate text-xs" title={paramText(f.params)}>
                  {paramText(f.params)}
                </span>
                <span role="cell">{fmtNum(f.sharpe)}</span>
                <span role="cell" className={f.net_return == null ? '' : f.net_return >= 0 ? 'text-gain' : 'text-loss'}>{fmtSignedPct(f.net_return)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

function foldsTable(folds: R['folds']): { columns: TableColumn[]; rows: Record<string, string>[] } {
  return {
    columns: [
      { key: 'fold', label: 'Fold', align: 'right' },
      { key: 'range', label: 'Test range' },
      { key: 'params', label: 'Parameters' },
      { key: 'sharpe', label: 'Sharpe', align: 'right' },
      { key: 'net', label: 'Net return', align: 'right' },
    ],
    rows: folds.map((f) => ({ fold: String(f.fold), range: fmtRange(f.test_start, f.test_end, 'short'), params: paramText(f.params), sharpe: fmtNum(f.sharpe), net: fmtSignedPct(f.net_return) })),
  }
}

const stressColumns: TableColumn[] = [
  { key: 'window', label: 'Window' },
  { key: 'dates', label: 'Dates' },
  { key: 'strategy', label: 'Strategy return', align: 'right' },
  { key: 'benchmark', label: 'Benchmark return', align: 'right' },
  { key: 'drawdown', label: 'Maximum Drawdown', align: 'right' },
  { key: 'bars', label: 'Bars', align: 'right' },
]

function stressRows(rows: R['stress']): Record<string, string>[] {
  return rows.map((w) => ({
    window: plainWords(w.name), dates: fmtRange(w.start, w.end, 'short'), strategy: fmtSignedPct(w.strategy_return), benchmark: fmtSignedPct(w.benchmark_return),
    drawdown: fmtDd(w.max_drawdown), bars: String(w.n_bars),
  }))
}

export function StressTable({ rows, sample, origin }: { rows: R['stress']; sample?: boolean; origin?: { symbol?: string; runLabel?: string } }) {
  if (rows.length === 0) return <p className="text-sm text-muted">No stress windows overlap the data.</p>
  const tone = (v: string) => (v.startsWith('+') ? 'text-gain' : v.startsWith('−') ? 'text-loss' : '')
  return (
    <TableCard
      title="Stress windows"
      icon={Flame}
      info="Strategy versus benchmark inside named historical sell offs. A strategy that loses less than the benchmark here is giving real protection."
      columns={stressColumns}
      rows={stressRows(rows)}
      isSample={sample}
      galleryOrigin={origin}
      testId="sec-stress"
      renderCell={(v, _row, c) => {
        const t = v == null ? MISSING : String(v)
        return <span className={c.key === 'strategy' || c.key === 'benchmark' ? tone(t) : c.key === 'drawdown' && t !== MISSING ? 'text-loss' : ''}>{t}</span>
      }}
    />
  )
}

function Risk({ r }: { r: R }) {
  const keys = sortQuantileKeys(Object.keys(r.drawdown_quantiles))
  return (
    <div data-testid="mc-risk">
      <StatGrid cols={4}>
        <Tile label="Chance of ruin" icon={Skull} value={r.ruin_probability} format={fmtPct} tone={r.ruin_probability ? 'loss' : 'neutral'} help={H.ruin} countUp />
        {keys.map((k) => (
          <Tile key={k} label={`Maximum Drawdown, ${Number(k.slice(1))}th percentile`} icon={TrendingDown} value={r.drawdown_quantiles[k]} format={fmtDd} help={`The ${Number(k.slice(1))}th percentile of the maximum drawdown across simulated paths: ${Number(k.slice(1))} in 100 paths had a smaller worst fall.`} />
        ))}
      </StatGrid>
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
  const warnings = [...new Set([...(r.data.warnings ?? []), ...r.warnings])].map((w) => plainWords(w, false))
  const sample = r.data.is_sample
  const origin = { symbol: r.data.symbol, runLabel: runLabel(r) }
  const metrics = metricsTable(r)
  const folds = foldsTable(r.folds)
  return (
    <div className="grid min-w-0 gap-4" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }} data-testid="bt-results">
      <Section id="warnings" title="Warnings" icon={TriangleAlert} className="grid min-w-0 gap-4" reveal={false}>
        {sample && (
          <Notice role="alert" tone="warning" testId="sample-banner" icon={TriangleAlert}>
            <span className="flex flex-wrap items-center gap-2 font-medium">
              <SampleBadge />
              SAMPLE data: synthetic, not a real market history.
            </span>
          </Notice>
        )}
        {r.mode === 'split' && (
          <Notice role="alert" tone="warning" testId="split-result-warning" icon={TriangleAlert}>
            <span className="font-medium">⚠ Single train and test split. Least trustworthy: one lucky split proves nothing.</span>
          </Notice>
        )}
        <WarningList warnings={warnings} defaultOpen />
        <p className="rounded-lg border border-line bg-surface flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-3 text-sm" data-testid="headline-period">
          <Icon icon={Flag} size={16} className="text-accent" />
          <span>
            <strong>Headline:</strong> {headline}.{' '}
            <span className="num">{r.data.symbol} · {strategyName(r.strategy)} · {modeName(r.mode)} · {fmtInt(r.data.n_bars)} bars ({fmtRange(r.data.first, r.data.last)}).</span>
          </span>
        </p>
      </Section>

      <Section id="metrics" title="Metrics" icon={BarChart3} className="grid min-w-0 gap-4" reveal={false}>
        <div data-testid="sec-metrics" className="min-w-0">
          <MetricGrid r={r} />
        </div>
        <TableCard
          title="Metrics table"
          icon={Table2}
          columns={metrics.columns}
          rows={metrics.rows}
          isSample={sample}
          galleryOrigin={origin}
          testId="metrics-table"
          maxHeight={360}
        />
      </Section>

      <Section id="performance" title="Performance" icon={TrendingUp} className="grid min-w-0 gap-4" reveal={false}>
        <ChartCard
          title="Equity and drawdown"
          icon={TrendingUp}
          info="The top line is what 1.0 invested at the start would have grown to, after costs. The lower panel shows how far below its previous high the equity was at each date."
          testId="sec-equity"
          isSample={sample}
          galleryOrigin={origin}
          height={460}
        >
          {({ height }) => <EquityChart result={r} title={headline} height={Math.max(300, height - 40)} />}
        </ChartCard>

        <ChartCard
          title="Price and trades"
          icon={ChartCandlestick}
          info="Candles with every buy (up triangle) and sell (down triangle). Each candle is one trading day; trades fill at the next bar's open (no lookahead)."
          testId="sec-candles"
          isSample={sample}
          galleryOrigin={origin}
          height={460}
        >
          {({ height }) => <CandleChart result={r} height={Math.max(300, height - 40)} />}
        </ChartCard>

        <ChartCard
          title="Monthly returns"
          icon={CalendarDays}
          info="One cell per month: positive months lean blue, negative months lean rose. Look for a result that depends on a few great months, or on a single year. A robust strategy earns across many cells."
          testId="sec-monthly"
          isSample={sample}
          galleryOrigin={origin}
          fullscreenable={false}
        >
          <MonthlyHeatmap result={r} />
        </ChartCard>

        <ChartCard
          title="Rolling Sharpe"
          icon={Activity}
          info="The Sharpe ratio over a sliding window, annualised. A steady line above zero is reassuring. A line that swings from great to negative means the edge comes and goes."
          testId="sec-rolling"
          isSample={sample}
          galleryOrigin={origin}
          fullscreenable={false}
        >
          <RollingSharpeChart result={r} />
        </ChartCard>
      </Section>

      <Section id="overfitting" title="Overfitting" icon={ScanSearch} className="grid min-w-0 gap-4" reveal={false}>
        {hasPbo && (
          <ChartCard
            title="Probability of backtest overfitting"
            icon={ScanSearch}
            info={H.pbo + ' The histogram shows the logit of that out of sample rank for each split; at or below zero is the overfit side.'}
            testId="sec-pbo"
            isSample={sample}
            galleryOrigin={origin}
            fullscreenable={false}
          >
            <div className="grid min-w-0 gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))' }}>
              <PboGauge pbo={r.metrics.pbo} />
              <PboHistogram result={r} />
            </div>
          </ChartCard>
        )}

        {hasDist && (
          <ChartCard
            title="Sharpe distribution"
            icon={Sigma}
            info="Spread of Sharpe across paths, simulations or shuffles. One Sharpe number can be luck. The distribution shows how much it varies: a wide spread or one that straddles zero means the edge is not reliable."
            testId="sec-dist"
            isSample={sample}
            galleryOrigin={origin}
            fullscreenable={false}
          >
            <SharpeDistribution result={r} />
          </ChartCard>
        )}
      </Section>

      <Section id="simulation" title="Simulation" icon={Skull} className="grid min-w-0 gap-4" reveal={false}>
        {hasBands && <BandsCard result={r} origin={origin} />}
        {hasRisk && (
          <Card title="Ruin and drawdown odds" level={3} testId="sec-risk" className="grid min-w-0 gap-4">
            <Risk r={r} />
          </Card>
        )}
      </Section>

      <Section id="folds-stress" title="Folds" icon={Layers} className="grid min-w-0 gap-4" reveal={false}>
        {r.folds.length > 0 && (
          <TableCard
            title={`Folds (${r.folds.length})`}
            icon={Layers}
            info="Each train and test split with its test Sharpe and return. The thin bar is the data the parameters were tuned on; the thick outlined bar is the unseen test block. Results are judged only on the test blocks."
            columns={folds.columns}
            rows={folds.rows}
            isSample={sample}
            galleryOrigin={origin}
            testId="sec-folds"
          >
            <FoldsTable folds={r.folds} />
          </TableCard>
        )}
        {r.stress.length > 0 && <StressTable rows={r.stress} sample={sample} origin={origin} />}
      </Section>
      <p className="text-xs text-muted" data-run-id={r.run_id}>
        <Icon icon={CircleCheck} size={12} className="mr-1 inline" />
        Research only, not investment advice. <span className="num">{fmtInt(Math.round(r.runtime_ms))}</span> milliseconds.
      </p>
    </div>
  )
}

