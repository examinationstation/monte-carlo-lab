import {
  Activity, BarChart3, CalendarDays, ChartCandlestick, Flag, Flame, Gauge, Layers, Microscope, Percent, Repeat, Scale, ShieldAlert,
  Sigma, Timer, TrendingDown, TrendingUp, Wallet, Hourglass, Coins, Waves, Ruler, Hash, ScanSearch, Skull, TriangleAlert, Sparkles, CircleCheck, Trophy, ArrowDownUp, Target,
  type LucideIcon,
} from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import type { BacktestResult } from '../../api/client'
import { ChartCard, Icon, SampleBadge, Section, StatGrid, StatTile, WarningList, type StatTileProps } from '../../components'
import {
  BandsCard, CandleChart, EquityChart, MonthlyHeatmap, PboGauge, PboHistogram, RollingSharpeChart, SharpeDistribution,
} from '../../charts/backtest/BacktestCharts'
import { headlineLabel, pboZone } from '../../charts/backtest/figures'
import { sortQuantileKeys } from '../../charts/common'
import { METRIC_HELP as H, N_TRIALS_HELP } from './catalog'

type R = BacktestResult
type Num = number | null | undefined

export const fmtNum = (v: Num, d = 2): string => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(d))
export const fmtPct = (v: Num, d = 1): string => (v == null || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(d)}%`)
export const fmtSignedPct = (v: Num, d = 1): string => (v == null || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(d)}%`)
/** Drawdowns are positive loss fractions in the API; show them as negative percents. */
export const fmtDd = (v: Num, d = 1): string => (v == null || !Number.isFinite(v) ? '—' : v === 0 ? '0.0%' : `−${(v * 100).toFixed(d)}%`)

/** Green for a positive number, red for a negative one, neutral when undefined or zero. */
const signTone = (v: Num): StatTileProps['tone'] => (v == null || !Number.isFinite(v) || v === 0 ? 'neutral' : v > 0 ? 'up' : 'down')

/** A metric tile (kept on the legacy `metric-card` test id). */
function Tile(p: StatTileProps) {
  return <StatTile testId="metric-card" {...p} />
}

function Panel({ title, icon, testId, note, children }: { title: string; icon: LucideIcon; testId?: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="glass grid min-w-0 gap-4 p-4 sm:p-5" data-testid={testId} aria-label={title}>
      <div>
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Icon icon={icon} size={18} className="text-accent" />
          {title}
        </h2>
        {note}
      </div>
      {children}
    </section>
  )
}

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

export function MetricGrid({ r }: { r: R }) {
  const m = r.metrics
  const dsrWarn = r.warnings.find((w) => /deflated|dsr/i.test(w))
  const minTrl = m.min_track_record_length
  const minTrlOk = minTrl != null && Number.isFinite(minTrl)
  const trlShort = minTrlOk && minTrl > m.n_obs
  const probTone = (v: Num): StatTileProps['tone'] => (v == null || !Number.isFinite(v) ? 'neutral' : v >= 0.95 ? 'up' : v < 0.5 ? 'warn' : 'neutral')
  const pbo = pboZone(m.pbo)
  return (
    <div className="grid min-w-0 gap-5" data-testid="metric-grid">
      <Group title="Return" icon={TrendingUp}>
        <Tile label="CAGR" icon={TrendingUp} value={m.cagr} format={fmtSignedPct} tone={signTone(m.cagr)} help={H.cagr} countUp />
        <Tile label="Net return" icon={Wallet} value={m.net_return} format={fmtSignedPct} tone={signTone(m.net_return)} help={H.net_return} countUp />
        <Tile label="Gross return" icon={Coins} value={m.gross_return} format={fmtSignedPct} tone={signTone(m.gross_return)} help={H.gross_return} />
        <Tile label="Total costs" icon={Percent} value={m.total_costs} format={(v) => fmtPct(v, 2)} help={H.total_costs} />
        <Tile label="Alpha (annual)" icon={Sparkles} value={m.alpha} format={fmtSignedPct} tone={signTone(m.alpha)} help={H.alpha} />
        <Tile label="Beta" icon={ArrowDownUp} value={m.beta} format={fmtNum} help={H.beta} />
      </Group>
      <Group title="Risk" icon={ShieldAlert}>
        <Tile label="Volatility" icon={Activity} value={m.volatility} format={fmtPct} help={H.volatility} />
        <Tile label="Sharpe" icon={Gauge} value={m.sharpe} format={fmtNum} tone={signTone(m.sharpe)} help={H.sharpe} countUp />
        <Tile label="Sortino" icon={Gauge} value={m.sortino} format={fmtNum} help={H.sortino} />
        <Tile label="Calmar" icon={Scale} value={m.calmar} format={fmtNum} help={H.calmar} />
        <Tile label="Max drawdown" icon={TrendingDown} value={m.max_drawdown == null ? null : m.max_drawdown} format={fmtDd} tone={m.max_drawdown ? 'down' : 'neutral'} help={H.max_drawdown} countUp />
        <Tile label="Max DD duration" icon={Hourglass} value={m.max_drawdown_duration_days} unit="days" help={H.max_dd_duration} />
        <Tile label="Ulcer index" icon={Waves} value={m.ulcer_index} format={(v) => fmtNum(v, 3)} help={H.ulcer_index} />
        <Tile label="Skew" icon={Ruler} value={m.skew} format={fmtNum} help={H.skew} />
        <Tile label="Kurtosis" icon={Sigma} value={m.kurtosis} format={fmtNum} help={H.kurtosis} />
      </Group>
      <Group title="Trades" icon={Repeat}>
        <Tile label="Trades" icon={Hash} value={m.n_trades} help={H.trades} />
        <Tile label="Win rate" icon={Trophy} value={m.win_rate} format={fmtPct} help={H.win_rate} />
        <Tile label="Profit factor" icon={Scale} value={m.profit_factor} format={fmtNum} help={H.profit_factor} />
        <Tile label="Expectancy" icon={Target} value={m.expectancy} format={(v) => fmtSignedPct(v, 2)} tone={signTone(m.expectancy)} help={H.expectancy} />
        <Tile label="Turnover" icon={Repeat} value={m.turnover} format={fmtNum} help={H.turnover} />
        <Tile label="Exposure" icon={Layers} value={m.exposure} format={fmtPct} help={H.exposure} />
      </Group>
      <Group title="Overfitting" icon={Microscope}>
        <Tile label="PSR" icon={Sigma} value={m.probabilistic_sharpe} format={fmtPct} tone={probTone(m.probabilistic_sharpe)} help={H.psr} countUp />
        <Tile
          label="DSR"
          icon={Sigma}
          value={m.deflated_sharpe == null ? null : m.deflated_sharpe}
          format={fmtPct}
          tone={probTone(m.deflated_sharpe)}
          help={H.dsr}
          countUp
          hint={
            m.deflated_sharpe == null ? (
              <span className="text-warn" data-testid="dsr-note">
                {dsrWarn ?? 'Deflated Sharpe is undefined for this run (not enough trials or observations).'}
              </span>
            ) : undefined
          }
        />
        <Tile
          label="MinTRL (bars)"
          icon={Timer}
          value={minTrlOk ? `${Math.ceil(minTrl)} vs ${m.n_obs} obs` : null}
          tone={minTrlOk ? (trlShort ? 'warn' : 'up') : 'neutral'}
          help={H.min_trl}
          hint={
            minTrlOk ? (
              <span className={trlShort ? 'text-warn' : ''} data-testid="mintrl-note">
                {trlShort ? '⚠ Track record too short' : '✓ Track record long enough'}
              </span>
            ) : undefined
          }
        />
        <Tile
          label="PBO"
          icon={ScanSearch}
          value={m.pbo == null ? null : `${m.pbo.toFixed(2)} (${pbo?.label ?? ''})`}
          tone={pbo ? (pbo.key === 'low' ? 'up' : pbo.key === 'moderate' ? 'warn' : 'down') : 'neutral'}
          help={H.pbo}
        />
        <Tile label="n_trials (DSR input)" icon={Hash} value={m.n_trials} help={N_TRIALS_HELP} nativeTitle />
        <Tile label="n_trials logged" icon={Hash} value={r.n_trials_logged} help={N_TRIALS_HELP} nativeTitle />
        <Tile label="Observations" icon={BarChart3} value={m.n_obs} help={H.n_obs} />
      </Group>
      <details className="text-xs text-muted">
        <summary className="cursor-pointer font-medium">What do the three n_trials numbers mean?</summary>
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
        <rect key={i} data-kind="train" x={x(q[0])} y="3" width={Math.max(1.5, x(q[1]) - x(q[0]))} height="8" rx="2" fill="var(--c5)" />
      ))}
      <rect data-kind="test" x={x(f.test_start)} y="1" width={Math.max(2.5, x(f.test_end) - x(f.test_start))} height="12" rx="2" fill="var(--c1)" stroke="var(--text)" strokeWidth="1" />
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
  if (folds.length === 0) return <p className="text-sm text-muted">No folds for this mode.</p>
  const first = Math.max(0, Math.floor(top / ROW_H) - OVERSCAN)
  const last = Math.min(folds.length, Math.ceil((top + VIEW_H) / ROW_H) + OVERSCAN)
  const cols = '44px 170px 150px minmax(120px,1fr) 70px 80px'
  return (
    <div role="table" aria-label="Folds" aria-rowcount={folds.length + 1} className="min-w-0 overflow-x-auto">
      <div style={{ minWidth: 640 }}>
        <div role="row" className="grid gap-2 px-2 pb-1 text-xs font-semibold text-muted" style={{ gridTemplateColumns: cols }}>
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
                className="num grid items-center gap-2 px-2 text-sm"
                style={{ gridTemplateColumns: cols, position: 'absolute', top: (first + i) * ROW_H, height: ROW_H, left: 0, right: 0, borderTop: '1px solid var(--panel-border)' }}
              >
                <span role="cell">{f.fold}</span>
                <span role="cell">
                  <MiniTimeline f={f} lo={lo} hi={hi} />
                </span>
                <span role="cell" className="text-xs">
                  {f.test_start} to {f.test_end}
                  {f.test_groups.length > 0 && <span className="text-muted"> (groups {f.test_groups.join(',')})</span>}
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

export function StressTable({ rows }: { rows: R['stress'] }) {
  if (rows.length === 0) return <p className="text-sm text-muted">No stress windows overlap the data.</p>
  const tone = (v: Num) => (v == null || !Number.isFinite(v) ? '' : v >= 0 ? 'text-up' : 'text-down')
  return (
    <div className="min-w-0 overflow-x-auto">
      <table className="num w-full text-sm" aria-label="Stress windows">
        <thead>
          <tr className="text-left text-xs text-muted">
            <th scope="col" className="py-1 pr-3">Window</th>
            <th scope="col" className="pr-3">Dates</th>
            <th scope="col" className="pr-3">Strategy return</th>
            <th scope="col" className="pr-3">Benchmark return</th>
            <th scope="col" className="pr-3">Max drawdown</th>
            <th scope="col">Bars</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((w) => (
            <tr key={w.name} style={{ borderTop: '1px solid var(--panel-border)' }}>
              <th scope="row" className="py-1.5 pr-3 text-left font-normal">{w.name}</th>
              <td className="pr-3 text-xs">{w.start} to {w.end}</td>
              <td className={`pr-3 ${tone(w.strategy_return)}`}>{fmtSignedPct(w.strategy_return)}</td>
              <td className={`pr-3 ${tone(w.benchmark_return)}`}>{fmtSignedPct(w.benchmark_return)}</td>
              <td className="pr-3 text-down">{fmtDd(w.max_drawdown)}</td>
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
    <div data-testid="mc-risk">
      <StatGrid min={165}>
        <Tile label="Ruin probability" icon={Skull} value={r.ruin_probability} format={fmtPct} tone={r.ruin_probability ? 'down' : 'neutral'} help={H.ruin} countUp />
        {keys.map((k) => (
          <Tile key={k} label={`Max drawdown ${k}`} icon={TrendingDown} value={r.drawdown_quantiles[k]} format={fmtDd} help={`The ${k} quantile of the maximum drawdown across simulated paths: ${k.replace('p', '')} in 100 paths had a smaller worst fall.`} />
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
  const warnings = [...new Set([...(r.data.warnings ?? []), ...r.warnings])]
  const sample = r.data.is_sample
  return (
    <div className="grid min-w-0 gap-5" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }} data-testid="bt-results">
      <Section id="warnings" title="Warnings" className="grid min-w-0 gap-5" reveal={false}>
      {sample && (
        <div role="alert" data-testid="sample-banner" className="glass flex flex-wrap items-center gap-2 border-warn/50 px-4 py-3 text-sm font-semibold text-warn" style={{ borderColor: 'color-mix(in srgb, var(--warn) 55%, transparent)' }}>
          <SampleBadge />
          SAMPLE data: synthetic, not a real market history.
        </div>
      )}
      {r.mode === 'split' && (
        <div role="alert" data-testid="split-result-warning" className="glass flex items-start gap-2 px-4 py-3 text-sm font-semibold text-warn" style={{ borderColor: 'color-mix(in srgb, var(--warn) 55%, transparent)' }}>
          <Icon icon={TriangleAlert} size={16} className="mt-0.5 shrink-0" />
          <span>⚠ Single train/test split. Least trustworthy: one lucky split proves nothing.</span>
        </div>
      )}
      <WarningList warnings={warnings} defaultOpen />
      <p className="glass flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-3 text-sm" data-testid="headline-period">
        <Icon icon={Flag} size={16} className="text-accent" />
        <span>
          <strong>Headline period:</strong> {headline}. <span className="num">{r.data.symbol} · {r.strategy} · {r.mode} · {r.data.n_bars} bars ({r.data.first} to {r.data.last}).</span>
        </span>
      </p>
      </Section>

      <Section id="metrics" title="Metrics" reveal={false}>
      <Panel title="Metrics" icon={BarChart3} testId="sec-metrics" note={<p className="mt-0.5 text-xs text-muted">Hover the <span aria-hidden="true">i</span> on any metric for a plain explanation.</p>}>
        <MetricGrid r={r} />
      </Panel>
      </Section>

      <Section id="performance" title="Performance charts" className="grid min-w-0 gap-5" reveal={false}>
      <ChartCard
        title="Equity and drawdown"
        icon={TrendingUp}
        subtitle={headline}
        info="The top line is what 1.0 invested at the start would have grown to, after costs. The lower panel shows how far below its previous high the equity was at each date."
        testId="sec-equity"
        isSample={sample}
        height={460}
      >
        {({ height }) => <EquityChart result={r} title={headline} height={Math.max(300, height - 40)} />}
      </ChartCard>

      <ChartCard
        title="Price and trades"
        icon={ChartCandlestick}
        subtitle="Candles with every buy (up-triangle) and sell (down-triangle)."
        info="Each candle is one trading day. Triangles mark where the strategy entered and exited, filled at the next bar's open (no lookahead)."
        testId="sec-candles"
        isSample={sample}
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
        fullscreenable={false}
      >
        <RollingSharpeChart result={r} />
      </ChartCard>
      </Section>

      <Section id="overfitting" title="Overfitting checks" className="grid min-w-0 gap-5" reveal={false}>
      {hasPbo && (
        <ChartCard
          title="Probability of backtest overfitting"
          icon={ScanSearch}
          subtitle="How often the best in-sample setting lands below median out of sample."
          info={H.pbo + ' The histogram shows the logit of that out-of-sample rank for each split; at or below zero is the overfit side.'}
          testId="sec-pbo"
          isSample={sample}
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
          fullscreenable={false}
        >
          <SharpeDistribution result={r} />
        </ChartCard>
      )}

      </Section>

      <Section id="simulation" title="Simulation and risk" className="grid min-w-0 gap-5" reveal={false}>
      {hasBands && <BandsCard result={r} />}
      {hasRisk && (
        <Panel title="Ruin and drawdown odds" icon={Skull} testId="sec-risk">
          <Risk r={r} />
        </Panel>
      )}
      </Section>

      <Section id="folds-stress" title="Folds and stress" className="grid min-w-0 gap-5" reveal={false}>

      {r.folds.length > 0 && (
        <ChartCard
          title={`Folds (${r.folds.length})`}
          icon={Layers}
          subtitle="Each train/test split with its test Sharpe and return."
          info="Blue is the data the parameters were tuned on; orange is the unseen test block. Results are judged only on the orange parts."
          testId="sec-folds"
          fullscreenable={false}
        >
          <FoldsTable folds={r.folds} />
        </ChartCard>
      )}
      {r.stress.length > 0 && (
        <ChartCard
          title="Stress windows"
          icon={Flame}
          subtitle="Strategy vs benchmark inside historical crashes."
          info="Named historical sell-offs. A strategy that loses less than the benchmark here is giving real protection."
          testId="sec-stress"
          isSample={sample}
          fullscreenable={false}
        >
          <StressTable rows={r.stress} />
        </ChartCard>
      )}
      </Section>
      <p className="text-xs text-muted">
        <Icon icon={CircleCheck} size={12} className="mr-1 inline" />
        Research and education tool, not investment advice. Run <span className="num">{r.run_id}</span>, <span className="num">{Math.round(r.runtime_ms)}</span> ms.
      </p>
    </div>
  )
}
