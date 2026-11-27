import { Box } from 'lucide-react'
import { MISSING, minus } from '../../lib/words'
import { useState } from 'react'
import type { BacktestResult } from '../../api/client'
import { Badge, CheckField, ChartCard, type ChartMode } from '../../components'
import { PlotFrame, rowsToCsv, sortQuantileKeys } from '../common'
import { readThemeTokens, useThemeVersion } from '../plotTheme'
import { usePlotly, type PlotSpec } from '../usePlotly'
import {
  PBO_ZONES, bandsFigure, bandsTerrain, bandsTerrainFigure, bandsTerrainSummary, candleFigure, distributionTitle, equityFigure, monthlyFigure, monthlyGrid, pboGaugeFigure,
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

export function EquityChart({ result, title, height = 420 }: { result: R; title: string; height?: number }) {
  const [bench, setBench] = useState(true)
  const hasBench = !!result.benchmark_equity
  const m = result.metrics
  return (
    <div>
      {hasBench && (
        <div className="px-2 pb-1">
          <CheckField label="Show benchmark equity" help="Overlay what simply holding the benchmark would have done, starting from the same 1.0." checked={bench} onChange={setBench} />
        </div>
      )}
      <FigureChart
        testId="bt-equity"
        height={height}
        hasData={result.equity.dates.length > 0}
        emptyText="No equity curve"
        ariaLabel={`Equity curve with drawdown underlay, ${title}. Net return ${m.net_return == null ? 'undefined' : minus((m.net_return * 100).toFixed(1)) + '%'}.`}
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

export function CandleChart({ result, height = 420 }: { result: R; height?: number }) {
  const c = result.candles
  return (
    <FigureChart
      testId="bt-candles"
      height={height}
      hasData={!!c && c.dates.length > 0}
      emptyText="No price data returned"
      ariaLabel={`Candlestick chart with ${result.trades.length} trade markers: buy up triangles and sell down triangles.`}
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

export function RollingSharpeChart({ result, height = 260 }: { result: R; height?: number }) {
  const s = result.rolling_sharpe
  return (
    <FigureChart
      testId="bt-rolling"
      height={height}
      hasData={s.dates.length > 0}
      emptyText="Not enough bars for a rolling Sharpe"
      ariaLabel="Rolling Sharpe ratio over time."
      deps={[result.run_id]}
      build={(gl) => rollingSharpeFigure(s, readThemeTokens(), gl)}
      csv={() => rowsToCsv([['date', 'rolling_sharpe'], ...s.dates.map((d, i) => [d, s.values[i]])])}
    />
  )
}

const PBO_TONE = { low: 'up', moderate: 'warn', overfit: 'down' } as const

export function PboGauge({ pbo }: { pbo: number | null | undefined }) {
  const zone = pboZone(pbo)
  return (
    <div data-testid="pbo-gauge">
      <FigureChart
        testId="bt-pbo-gauge"
        height={190}
        hasData={zone !== null}
        emptyText="Not available for this mode"
        ariaLabel={zone ? `Probability of Backtest Overfitting ${pbo!.toFixed(2)}: ${zone.label}.` : 'Probability of Backtest Overfitting not available.'}
        deps={[pbo]}
        build={() => (zone ? pboGaugeFigure(pbo!, readThemeTokens()) : null)}
      />
      <p className="px-2 text-sm font-semibold" data-testid="pbo-zone">
        {zone ? `Probability of Backtest Overfitting ${pbo!.toFixed(2)}: ${zone.label}` : `Probability of Backtest Overfitting: ${MISSING}`}
      </p>
      <ul className="mt-1 flex flex-wrap gap-2 px-2 text-xs" aria-label="Overfitting zones">
        {PBO_ZONES.map((z) => (
          <li key={z.key}>
            <Badge tone={zone?.key === z.key ? PBO_TONE[z.key] : 'neutral'} className={zone?.key === z.key ? 'ring-1 ring-current' : ''}>
              {z.label} ({z.range})
            </Badge>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function PboHistogram({ result, height = 240 }: { result: R; height?: number }) {
  const logits = result.pbo_logits
  return (
    <FigureChart
      testId="bt-pbo-hist"
      height={height}
      hasData={logits.length > 0}
      emptyText="No logits available"
      ariaLabel={`Histogram of ${logits.length} overfitting logits; values at or below zero are the overfit side.`}
      deps={[result.run_id]}
      build={() => pboHistogramFigure(logits, readThemeTokens())}
      csv={() => rowsToCsv([['logit'], ...logits.map((v) => [v])])}
    />
  )
}

export function SharpeDistribution({ result, height = 260 }: { result: R; height?: number }) {
  const kind = result.sharpe_distribution_kind
  const title = distributionTitle(kind)
  const vals = result.sharpe_distribution
  return (
    <div data-testid="sharpe-dist">
      <p className="px-2 text-sm font-semibold" data-testid="sharpe-dist-title">
        {title}
      </p>
      {kind === 'permutation_null' && (
        <p className="px-2 text-xs" style={{ color: 'var(--text-dim)' }} data-testid="perm-summary">
          Observed Sharpe {result.metrics.sharpe == null ? MISSING : minus(result.metrics.sharpe.toFixed(2))}; p value {result.p_value == null ? MISSING : result.p_value.toFixed(3)} (share of shuffled runs at least as good).
        </p>
      )}
      <FigureChart
        testId="bt-sharpe-dist"
        height={height}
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

/**
 * Equity quantile bands as a card: 2D bands, or (WebGL permitting) a 3D terrain of equity over bars x percentile.
 * Both come straight from `equity_bands` / `equity_band_x`; with neither there is no card at all.
 */
export function BandsCard({ result, origin }: { result: R; origin?: { symbol?: string; runLabel?: string } }) {
  const [mode, setMode] = useState<ChartMode>('2d')
  const themeVersion = useThemeVersion()
  const has = result.equity_band_x.length > 0 && Object.keys(result.equity_bands).length > 0
  const terrain = bandsTerrain(result.equity_bands, result.equity_band_x)
  const { ref, webgl } = usePlotly(
    (gl) => {
      if (!has) return null
      const t = readThemeTokens()
      return mode === '3d' && terrain && gl ? bandsTerrainFigure(terrain, t) : bandsFigure(result.equity_bands, result.equity_band_x, t)
    },
    [result.run_id, mode, themeVersion],
  )
  const can3d = webgl && terrain != null
  const view = mode === '3d' && can3d ? '3d' : '2d'
  return (
    <ChartCard
      title="Equity paths: the range of outcomes"
      icon={Box}
      subtitle="How an equity curve starting at 1.0 could unfold across the simulated or resampled paths."
      info="The shaded bands show where the middle 50% and 90% of paths ended up at each bar; the line is the median. Switch to 3D to see the same quantiles as a terrain: the far edge is the unluckiest path, the near edge the luckiest."
      testId="sec-bands"
      isSample={result.data.is_sample}
      galleryOrigin={origin}
      mode={view}
      onModeChange={setMode}
      modeLabels={{ '2d': '2D bands', '3d': '3D terrain' }}
      disable3d={can3d ? false : webgl ? 'Not enough quantiles for 3D' : 'Needs WebGL'}
      cameraRef={ref}
      cameraPresets
      summary={terrain ? bandsTerrainSummary(terrain) : undefined}
      height={380}
    >
      {({ height }) => (
        <div role="img" aria-label={view === '3d' && terrain ? bandsTerrainSummary(terrain) : 'Simulated equity quantile bands from the 5th to the 95th percentile, by bars from start.'} data-mode={view}>
          <PlotFrame
            plotRef={ref}
            height={height}
            hasData={has}
            emptyText="No equity bands"
            testId="bt-bands"
            pngName="bt-bands"
            csv={() => {
              const keys = sortQuantileKeys(Object.keys(result.equity_bands))
              return rowsToCsv([['bar', ...keys], ...result.equity_band_x.map((x, i) => [x, ...keys.map((k) => result.equity_bands[k]?.[i])])])
            }}
            csvName="bt-bands.csv"
          />
        </div>
      )}
    </ChartCard>
  )
}
