import {
  Activity, BarChart3, CalendarDays, ChartCandlestick, Flag, Flame, Gauge, Layers, Microscope, Percent, Repeat, Scale, ShieldAlert,
  Sigma, Timer, TrendingDown, TrendingUp, Wallet, Hourglass, Coins, Waves, Ruler, Hash, ScanSearch, Skull, TriangleAlert, Sparkles, CircleCheck, Trophy, ArrowDownUp, Target, Table2,
  type LucideIcon,
} from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import type { BacktestResult } from '../../api/client'
import { ChartCard, Icon, Plate, SampleBadge, Section, StatGrid, StatTile, TableCard, WarningList, type StatTileProps } from '../../components'
import type { TableColumn } from '../../gallery/types'
import { MISSING, fmtRange, metricName, minus, modeName, plainWords, strategyName } from '../../lib/words'
import {
  BandsCard, CandleChart, EquityChart, MonthlyHeatmap, PboGauge, PboHistogram, RollingSharpeChart, SharpeDistribution,
} from '../../charts/backtest/BacktestCharts'
import { headlineLabel, pboZone } from '../../charts/backtest/figures'
import { sortQuantileKeys } from '../../charts/common'
import { METRIC_HELP as H, N_TRIALS_HELP, paramLabel } from './catalog'

type R = BacktestResult
type Num = number | null | undefined

export const fmtNum = (v: Num, d = 2): string => (v == null || !Number.isFinite(v) ? MISSING : minus(v.toFixed(d)))
export const fmtPct = (v: Num, d = 1): string => (v == null || !Number.isFinite(v) ? MISSING : minus(`${(v * 100).toFixed(d)}%`))
export const fmtSignedPct = (v: Num, d = 1): string => (v == null || !Number.isFinite(v) ? MISSING : `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(d)}%`)
/** Drawdowns are positive loss fractions in the API; show them as negative percents. */
export const fmtDd = (v: Num, d = 1): string => (v == null || !Number.isFinite(v) ? MISSING : v === 0 ? '0.0%' : `−${(v * 100).toFixed(d)}%`)

/** Green for a positive number, red for a negative one, neutral when undefined or zero. */
const signTone = (v: Num): StatTileProps['tone'] => (v == null || !Number.isFinite(v) || v === 0 ? 'neutral' : v > 0 ? 'up' : 'down')

/** A metric tile (kept on the legacy `metric-card` test id). */
function Tile(p: StatTileProps) {
  return <StatTile testId="metric-card" {...p} />
}

/** Short full word description of a run for the gallery caption. */
const runLabel = (r: R) => `${strategyName(r.strategy)} with ${modeName(r.mode)}`

const FACE = 'grid min-w-0 gap-4 !p-4 !pt-8 sm:!p-5 sm:!pt-9'

function Group({ title, icon, children }: { title: string; icon: LucideIcon; children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-2.5">
      <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
        <Icon icon={icon} size={14} className="text-accent" />
        {title}
      </h3>
      <StatGrid min={165}>{children}</StatGrid>
    </div>
  )
}

interface MetricEntry extends StatTileProps {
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
  const probTone = (v: Num): StatTileProps['tone'] => (v == null || !Number.isFinite(v) ? 'neutral' : v >= 0.95 ? 'up' : v < 0.5 ? 'warn' : 'neutral')
  const pbo = pboZone(m.pbo)
  const e = (group: MetricEntry['group'], p: StatTileProps, text: string): MetricEntry => ({ group, ...p, text })
  const numText = (v: Num, f: (n: number) => string) => (v == null || !Number.isFinite(v) ? MISSING : f(v))
  return [
    e('Return', { label: metricName('cagr'), icon: TrendingUp, value: m.cagr, format: fmtSignedPct, tone: signTone(m.cagr), help: H.cagr, countUp: true }, fmtSignedPct(m.cagr)),
    e('Return', { label: metricName('net_return'), icon: Wallet, value: m.net_return, format: fmtSignedPct, tone: signTone(m.net_return), help: H.net_return, countUp: true }, fmtSignedPct(m.net_return)),
    e('Return', { label: metricName('gross_return'), icon: Coins, value: m.gross_return, format: fmtSignedPct, tone: signTone(m.gross_return), help: H.gross_return }, fmtSignedPct(m.gross_return)),
    e('Return', { label: metricName('total_costs'), icon: Percent, value: m.total_costs, format: (v) => fmtPct(v, 2), help: H.total_costs }, fmtPct(m.total_costs, 2)),
    e('Return', { label: 'Alpha per year', icon: Sparkles, value: m.alpha, format: fmtSignedPct, tone: signTone(m.alpha), help: H.alpha }, fmtSignedPct(m.alpha)),
    e('Return', { label: metricName('beta'), icon: ArrowDownUp, value: m.beta, format: fmtNum, help: H.beta }, fmtNum(m.beta)),
    e('Risk', { label: metricName('volatility'), icon: Activity, value: m.volatility, format: fmtPct, help: H.volatility }, fmtPct(m.volatility)),
    e('Risk', { label: metricName('sharpe'), icon: Gauge, value: m.sharpe, format: fmtNum, tone: signTone(m.sharpe), help: H.sharpe, countUp: true }, fmtNum(m.sharpe)),
    e('Risk', { label: metricName('sortino'), icon: Gauge, value: m.sortino, format: fmtNum, help: H.sortino }, fmtNum(m.sortino)),
    e('Risk', { label: metricName('calmar'), icon: Scale, value: m.calmar, format: fmtNum, help: H.calmar }, fmtNum(m.calmar)),
    e('Risk', { label: metricName('max_drawdown'), icon: TrendingDown, value: m.max_drawdown == null ? null : m.max_drawdown, format: fmtDd, tone: m.max_drawdown ? 'down' : 'neutral', help: H.max_drawdown, countUp: true }, fmtDd(m.max_drawdown)),
    e('Risk', { label: metricName('max_dd_duration'), icon: Hourglass, value: m.max_drawdown_duration_days, unit: 'days', help: H.max_dd_duration }, numText(m.max_drawdown_duration_days, (v) => `${v} days`)),
    e('Risk', { label: metricName('ulcer_index'), icon: Waves, value: m.ulcer_index, format: (v) => fmtNum(v, 3), help: H.ulcer_index }, fmtNum(m.ulcer_index, 3)),
    e('Risk', { label: metricName('skew'), icon: Ruler, value: m.skew, format: fmtNum, help: H.skew }, fmtNum(m.skew)),
    e('Risk', { label: metricName('kurtosis'), icon: Sigma, value: m.kurtosis, format: fmtNum, help: H.kurtosis }, fmtNum(m.kurtosis)),
    e('Trades', { label: metricName('trades'), icon: Hash, value: m.n_trades, help: H.trades }, numText(m.n_trades, String)),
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
            <span className="text-warn" data-testid="dsr-note">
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
        tone: minTrlOk ? (trlShort ? 'warn' : 'up') : 'neutral', help: H.min_trl,
        hint: minTrlOk ? (
          <span className={trlShort ? 'text-warn' : ''} data-testid="mintrl-note">
            {trlShort ? '⚠ Track record too short' : '✓ Track record long enough'}
          </span>
        ) : undefined,
      },
      minTrlOk ? `${Math.ceil(minTrl)} vs ${m.n_obs} observations` : MISSING,
    ),
    e(
      'Overfitting',
      {
        label: metricName('pbo'), icon: ScanSearch, value: m.pbo == null ? null : `${m.pbo.toFixed(2)} (${pbo?.label ?? ''})`,
        tone: pbo ? (pbo.key === 'low' ? 'up' : pbo.key === 'moderate' ? 'warn' : 'down') : 'neutral', help: H.pbo,
      },
      m.pbo == null ? MISSING : `${m.pbo.toFixed(2)} (${pbo?.label ?? ''})`,
    ),
    e('Overfitting', { label: 'Number of Trials used by the Deflated Sharpe Ratio', icon: Hash, value: m.n_trials, help: N_TRIALS_HELP, nativeTitle: true }, numText(m.n_trials, String)),
    e('Overfitting', { label: 'Number of Trials Logged', icon: Hash, value: r.n_trials_logged, help: N_TRIALS_HELP, nativeTitle: true }, numText(r.n_trials_logged, String)),
    e('Overfitting', { label: metricName('n_obs'), icon: BarChart3, value: m.n_obs, help: H.n_obs }, numText(m.n_obs, String)),
  ]
}

const GROUP_ICON: Record<MetricEntry['group'], LucideIcon> = { Return: TrendingUp, Risk: ShieldAlert, Trades: Repeat, Overfitting: Microscope }
const GROUPS: MetricEntry['group'][] = ['Return', 'Risk', 'Trades', 'Overfitting']

export function MetricGrid({ r }: { r: R }) {
  const entries = metricEntries(r)
  return (
    <div className="grid min-w-0 gap-5" data-testid="metric-grid">
      {GROUPS.map((g) => (
        <Group key={g} title={g} icon={GROUP_ICON[g]}>
          {entries.filter((x) => x.group === g).map(({ group: _g, text: _t, ...tile }) => <Tile key={tile.label} {...tile} />)}
        </Group>
      ))}
      <details className="text-xs text-muted">
        <summary className="cursor-pointer font-medium">What do the three numbers of trials mean?</summary>
        <ul className="mt-1 list-disc pl-5" data-testid="ntrials-explain">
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
      <line x1="0" x2="160" y1="7" y2="7" stroke="var(--panel-border)" strokeWidth="1" />
      {ranges.map((q, i) => (
        <rect key={i} data-kind="train" x={x(q[0])} y="3" width={Math.max(1.5, x(q[1]) - x(q[0]))} height="8" rx="2" fill="var(--c5)" />
      ))}
      <rect data-kind="test" x={x(f.test_start)} y="1" width={Math.max(2.5, x(f.test_end) - x(f.test_start))} height="12" rx="2" fill="var(--c1)" stroke="var(--text)" strokeWidth="1" />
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
          <span role="columnheader">Train in blue, test in orange</span>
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
                style={{ gridTemplateColumns: cols, position: 'absolute', top: (first + i) * ROW_H, height: ROW_H, left: 0, right: 0, borderTop: '1px solid var(--panel-border)' }}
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
                <span role="cell" className={f.net_return == null ? '' : f.net_return >= 0 ? 'text-up' : 'text-down'}>{fmtSignedPct(f.net_return)}</span>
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
  const tone = (v: string) => (v.startsWith('+') ? 'text-up' : v.startsWith('−') ? 'text-down' : '')
  return (
    <TableCard
      title="Stress windows"
      icon={Flame}
      subtitle="Strategy versus benchmark inside historical crashes."
      info="Named historical sell offs. A strategy that loses less than the benchmark here is giving real protection."
      columns={stressColumns}
      rows={stressRows(rows)}
      isSample={sample}
      galleryOrigin={origin}
      testId="sec-stress"
      renderCell={(v, _row, c) => {
        const t = v == null ? MISSING : String(v)
        return <span className={c.key === 'strategy' || c.key === 'benchmark' ? tone(t) : c.key === 'drawdown' && t !== MISSING ? 'text-down' : ''}>{t}</span>
      }}
    />
  )
}

function Risk({ r }: { r: R }) {
  const keys = sortQuantileKeys(Object.keys(r.drawdown_quantiles))
  return (
    <div data-testid="mc-risk">
      <StatGrid min={165}>
        <Tile label="Chance of ruin" icon={Skull} value={r.ruin_probability} format={fmtPct} tone={r.ruin_probability ? 'down' : 'neutral'} help={H.ruin} countUp />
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
    <div className="grid min-w-0 gap-5" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }} data-testid="bt-results">
      <Section id="warnings" title="Warnings" icon={TriangleAlert} className="grid min-w-0 gap-5" reveal={false}>
        {sample && (
          <div role="alert" data-testid="sample-banner" className="glass flex flex-wrap items-center gap-2 px-4 py-3 text-sm font-semibold text-warn">
            <SampleBadge />
            SAMPLE data: synthetic, not a real market history.
          </div>
        )}
        {r.mode === 'split' && (
          <div role="alert" data-testid="split-result-warning" className="glass flex items-start gap-2 px-4 py-3 text-sm font-semibold text-warn">
            <Icon icon={TriangleAlert} size={16} className="mt-0.5 shrink-0" />
            <span>⚠ Single train and test split. Least trustworthy: one lucky split proves nothing.</span>
          </div>
        )}
        <WarningList warnings={warnings} defaultOpen />
        <p className="glass flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-3 text-sm" data-testid="headline-period">
          <Icon icon={Flag} size={16} className="text-accent" />
          <span>
            <strong>Headline period:</strong> {headline}.{' '}
            <span className="num">{r.data.symbol} · {strategyName(r.strategy)} · {modeName(r.mode)} · {r.data.n_bars.toLocaleString()} bars ({fmtRange(r.data.first, r.data.last)}).</span>
          </span>
        </p>
      </Section>

      <Section id="metrics" title="Metrics" icon={BarChart3} className="grid min-w-0 gap-5" reveal={false}>
        <Plate label="Key metrics" icon={BarChart3} level={3} testId="sec-metrics" bodyClassName={FACE}>
          <p className="text-xs text-muted">Hover the information mark on any metric for a plain explanation.</p>
          <MetricGrid r={r} />
        </Plate>
        <TableCard
          title="Metrics table"
          icon={Table2}
          subtitle="Every metric of the tiles above in one table."
          columns={metrics.columns}
          rows={metrics.rows}
          isSample={sample}
          galleryOrigin={origin}
          testId="metrics-table"
          maxHeight={360}
        />
      </Section>

      <Section id="performance" title="Performance charts" icon={TrendingUp} className="grid min-w-0 gap-5" reveal={false}>
        <ChartCard
          title="Equity and drawdown"
          icon={TrendingUp}
          subtitle={headline}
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
          subtitle="Candles with every buy (up triangle) and sell (down triangle)."
          info="Each candle is one trading day. Triangles mark where the strategy entered and exited, filled at the next bar's open (no lookahead)."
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
          subtitle="One cell per month; blue gained, orange lost."
          info="Look for a result that depends on a few great months, or on a single year. A robust strategy earns across many cells."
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
          subtitle="The Sharpe ratio over a sliding window, annualised."
          info="A steady line above zero is reassuring. A line that swings from great to negative means the edge comes and goes."
          testId="sec-rolling"
          isSample={sample}
          galleryOrigin={origin}
          fullscreenable={false}
        >
          <RollingSharpeChart result={r} />
        </ChartCard>
      </Section>

      <Section id="overfitting" title="Overfitting checks" icon={ScanSearch} className="grid min-w-0 gap-5" reveal={false}>
        {hasPbo && (
          <ChartCard
            title="Probability of backtest overfitting"
            icon={ScanSearch}
            subtitle="How often the best tuned setting lands below the median out of sample."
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
            subtitle="Spread of Sharpe across paths, simulations or shuffles."
            info="One Sharpe number can be luck. The distribution shows how much it varies: a wide spread or one that straddles zero means the edge is not reliable."
            testId="sec-dist"
            isSample={sample}
            galleryOrigin={origin}
            fullscreenable={false}
          >
            <SharpeDistribution result={r} />
          </ChartCard>
        )}
      </Section>

      <Section id="simulation" title="Simulation and risk" icon={Skull} className="grid min-w-0 gap-5" reveal={false}>
        {hasBands && <BandsCard result={r} origin={origin} />}
        {hasRisk && (
          <Plate label="Ruin and drawdown odds" icon={Skull} level={3} testId="sec-risk" bodyClassName={FACE}>
            <Risk r={r} />
          </Plate>
        )}
      </Section>

      <Section id="folds-stress" title="Folds and stress" icon={Layers} className="grid min-w-0 gap-5" reveal={false}>
        {r.folds.length > 0 && (
          <TableCard
            title={`Folds (${r.folds.length})`}
            icon={Layers}
            subtitle="Each train and test split with its test Sharpe and return."
            info="Blue is the data the parameters were tuned on; orange is the unseen test block. Results are judged only on the orange parts."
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
        Research and education tool, not investment advice. This run took <span className="num">{Math.round(r.runtime_ms).toLocaleString()}</span> milliseconds.
      </p>
    </div>
  )
}

