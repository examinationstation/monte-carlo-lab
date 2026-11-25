import { useState } from 'react'
import type { BacktestResult } from '../../api/client'
import { PlotFrame, rowsToCsv, sortQuantileKeys } from '../common'
import { readThemeTokens, useThemeVersion } from '../plotTheme'
import { usePlotly, type PlotSpec } from '../usePlotly'
import {
  PBO_ZONES, bandsFigure, candleFigure, distributionTitle, equityFigure, monthlyFigure, monthlyGrid, pboGaugeFigure,
  pboHistogramFigure, pboZone, rollingSharpeFigure, sharpeDistributionFigure,
} from './figures'

interface FrameProps {
  build: (webgl: boolean) => PlotSpec | null
  deps: readonly unknown[]
  hasData: boolean
  height: number
  emptyText: string
  testId: string
  ariaLabel: string
  csv?: () => string
  csvName?: string
}

/** One Plotly figure in a PlotFrame (PNG + CSV export) with an aria-label summary. */
function FigureChart(p: FrameProps) {
  const themeVersion = useThemeVersion()
  const { ref } = usePlotly(p.build, [...p.deps, themeVersion])
  return (
    <div role="img" aria-label={p.ariaLabel}>
      <PlotFrame plotRef={ref} height={p.height} hasData={p.hasData} emptyText={p.emptyText} testId={p.testId} pngName={p.testId} csv={p.csv} csvName={p.csvName ?? `${p.testId}.csv`} />
    </div>
  )
}

type R = BacktestResult

export function EquityChart({ result, title }: { result: R; title: string }) {
  const [bench, setBench] = useState(true)
  const hasBench = !!result.benchmark_equity
  const m = result.metrics
  return (
    <div>
      {hasBench && (
        <label className="flex items-center gap-2 px-2 text-xs" style={{ color: 'var(--text-dim)' }}>
          <input type="checkbox" checked={bench} onChange={(e) => setBench(e.target.checked)} />
          Show benchmark equity
        </label>
      )}
      <FigureChart
        testId="bt-equity"
        height={420}
        hasData={result.equity.dates.length > 0}
        emptyText="No equity curve"
        ariaLabel={`Equity curve with drawdown underlay, ${title}. Net return ${m.net_return == null ? 'undefined' : (m.net_return * 100).toFixed(1) + '%'}.`}
        deps={[result.run_id, bench]}
        build={(gl) => equityFigure(result, bench && hasBench, `Equity and drawdown: ${title}`, readThemeTokens(), gl)}
        csv={() =>
          rowsToCsv([
            ['date', 'equity', 'drawdown_fraction', ...(hasBench ? ['benchmark_equity'] : [])],
            ...result.equity.dates.map((d, i) => [d, result.equity.values[i], result.drawdown.values[i], ...(hasBench ? [result.benchmark_equity!.values[i]] : [])]),
          ])
        }
      />
    </div>
  )
}

export function CandleChart({ result }: { result: R }) {
  const c = result.candles
  return (
    <FigureChart
      testId="bt-candles"
      height={420}
      hasData={!!c && c.dates.length > 0}
      emptyText="No price data returned"
      ariaLabel={`Candlestick chart with ${result.trades.length} trade markers: buy up-triangles and sell down-triangles.`}
      deps={[result.run_id]}
      build={() => (c && c.dates.length > 0 ? candleFigure(c, result.trades, readThemeTokens()) : null)}
      csv={() => rowsToCsv([['date', 'side', 'price', 'qty'], ...result.trades.map((x) => [x.date, x.side, x.price, x.qty])])}
      csvName="bt-trades.csv"
    />
  )
}

export function MonthlyHeatmap({ result }: { result: R }) {
  const { years } = monthlyGrid(result.monthly_returns)
  return (
    <FigureChart
      testId="bt-monthly"
      height={Math.max(220, 70 + years.length * 34)}
      hasData={years.length > 0}
      emptyText="No monthly returns"
      ariaLabel={`Monthly returns heatmap, ${years.length} years.`}
      deps={[result.run_id]}
      build={() => monthlyFigure(result.monthly_returns, readThemeTokens())}
      csv={() => {
        const g = monthlyGrid(result.monthly_returns)
        return rowsToCsv([['year', ...Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'))], ...g.years.map((y, i) => [y, ...g.z[i]])])
      }}
    />
  )
}

export function RollingSharpeChart({ result }: { result: R }) {
  const s = result.rolling_sharpe
  return (
    <FigureChart
      testId="bt-rolling"
      height={260}
      hasData={s.dates.length > 0}
      emptyText="Not enough bars for a rolling Sharpe"
      ariaLabel="Rolling Sharpe ratio over time."
      deps={[result.run_id]}
      build={(gl) => rollingSharpeFigure(s, readThemeTokens(), gl)}
      csv={() => rowsToCsv([['date', 'rolling_sharpe'], ...s.dates.map((d, i) => [d, s.values[i]])])}
    />
  )
}

export function PboGauge({ pbo }: { pbo: number | null | undefined }) {
  const zone = pboZone(pbo)
  return (
    <div data-testid="pbo-gauge">
      <FigureChart
        testId="bt-pbo-gauge"
        height={190}
        hasData={zone !== null}
        emptyText="PBO not available for this mode"
        ariaLabel={zone ? `Probability of backtest overfitting ${pbo!.toFixed(2)}: ${zone.label}.` : 'Probability of backtest overfitting not available.'}
        deps={[pbo]}
        build={() => (zone ? pboGaugeFigure(pbo!, readThemeTokens()) : null)}
      />
      <p className="px-2 text-sm font-semibold" data-testid="pbo-zone">
        {zone ? `PBO ${pbo!.toFixed(2)}: ${zone.label}` : 'PBO: —'}
      </p>
      <ul className="flex flex-wrap gap-x-4 px-2 text-xs" style={{ color: 'var(--text-dim)' }} aria-label="PBO zones">
        {PBO_ZONES.map((z) => (
          <li key={z.key} style={{ fontWeight: zone?.key === z.key ? 700 : 400 }}>
            {z.label} ({z.range})
          </li>
        ))}
      </ul>
    </div>
  )
}

export function PboHistogram({ result }: { result: R }) {
  const logits = result.pbo_logits
  return (
    <FigureChart
      testId="bt-pbo-hist"
      height={240}
      hasData={logits.length > 0}
      emptyText="No PBO logits"
      ariaLabel={`Histogram of ${logits.length} PBO logits; values at or below zero are the overfit side.`}
      deps={[result.run_id]}
      build={() => pboHistogramFigure(logits, readThemeTokens())}
      csv={() => rowsToCsv([['logit'], ...logits.map((v) => [v])])}
    />
  )
}

export function SharpeDistribution({ result }: { result: R }) {
  const kind = result.sharpe_distribution_kind
  const title = distributionTitle(kind)
  const vals = result.sharpe_distribution
  return (
    <div data-testid="sharpe-dist">
      <h3 className="px-2 text-sm font-semibold" data-testid="sharpe-dist-title">
        {title}
      </h3>
      {kind === 'permutation_null' && (
        <p className="px-2 text-xs" style={{ color: 'var(--text-dim)' }} data-testid="perm-summary">
          Observed Sharpe {result.metrics.sharpe == null ? '—' : result.metrics.sharpe.toFixed(2)}; p-value {result.p_value == null ? '—' : result.p_value.toFixed(3)} (share of shuffled runs at least as good).
        </p>
      )}
      <FigureChart
        testId="bt-sharpe-dist"
        height={240}
        hasData={vals.length > 0}
        emptyText="No Sharpe distribution for this mode"
        ariaLabel={`${title}: ${vals.length} values.`}
        deps={[result.run_id]}
        build={() => sharpeDistributionFigure(vals, kind, readThemeTokens(), result.metrics.sharpe, result.p_value)}
        csv={() => rowsToCsv([['sharpe'], ...vals.map((v) => [v])])}
      />
    </div>
  )
}

export function BandsChart({ result }: { result: R }) {
  const has = result.equity_band_x.length > 0 && Object.keys(result.equity_bands).length > 0
  return (
    <FigureChart
      testId="bt-bands"
      height={320}
      hasData={has}
      emptyText="No equity bands"
      ariaLabel="Simulated equity quantile bands, p05 to p95, by bars from start."
      deps={[result.run_id]}
      build={() => bandsFigure(result.equity_bands, result.equity_band_x, readThemeTokens())}
      csv={() => {
        const keys = sortQuantileKeys(Object.keys(result.equity_bands))
        return rowsToCsv([['bar', ...keys], ...result.equity_band_x.map((x, i) => [x, ...keys.map((k) => result.equity_bands[k]?.[i])])])
      }}
    />
  )
}
