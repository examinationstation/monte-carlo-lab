import { Badge, ChartCard } from '../../components'
import { fmtNumber, fmtRatio } from '../../lib/format'
import { PlotFrame } from '../common'
import { paramLabel } from '../../views/backtest/catalog'
import { useThemeVersion } from '../plotTheme'
import { usePlotly } from '../usePlotly'
import {
  bestCell,
  logitCsv,
  logitHistogramFigure,
  surfaceCsv,
  surfaceHasData,
  surfaceHeatmapFigure,
  type SurfaceData,
} from './figures'

/**
 * The parameter surface as a card: a 2D heatmap of the objective over the two searched parameters
 * (sequential scale, cell values in readable text, the best cell outlined and labelled). No 3D view.
 */
export function SurfaceChart({ surface, height = 420, isSample, origin }: { surface: SurfaceData | null | undefined; height?: number; isSample?: boolean; origin?: { symbol?: string; runLabel?: string } }) {
  const themeVersion = useThemeVersion()
  const has = surfaceHasData(surface)
  const { ref } = usePlotly(() => surfaceHeatmapFigure(surface), [surface, themeVersion])
  const best = has ? bestCell(surface!.z) : null
  const summary = has
    ? `Parameter surface of ${paramLabel(surface!.x_param)} by ${paramLabel(surface!.y_param)}, ${surface!.xs.length} by ${surface!.ys.length} cells` +
      (best ? `. Best cell: ${paramLabel(surface!.x_param)} ${surface!.xs[best.ix]}, ${paramLabel(surface!.y_param)} ${surface!.ys[best.iy]}, value ${fmtNumber(best.value, { dp: 3 })}.` : '')
    : 'Parameter surface (no data)'
  return (
    <ChartCard
      title="Parameter surface"
      subtitle={has ? `${paramLabel(surface!.x_param)} by ${paramLabel(surface!.y_param)}` : undefined}
      info="A broad, gently sloping plateau means the result does not depend on exact settings. A single sharp spike means it probably does: that is what overfitting looks like. Darker cells score higher."
      testId="sec-surface"
      isSample={isSample}
      galleryOrigin={origin}
      summary={summary}
      height={height}
      toolbar={has && best ? <Badge tone="accent">Best {fmtNumber(best.value, { dp: 3 })}</Badge> : undefined}
    >
      {({ height: h }) => (
        <div role="img" aria-label={summary} data-testid="surface-heatmap">
          <PlotFrame
            plotRef={ref}
            height={h}
            hasData={has}
            emptyText="No surface: the search space needs at least one parameter with finite trial values."
            pngName="optimiser-surface"
            csv={has ? () => surfaceCsv(surface!) : undefined}
            csvName="optimiser-surface.csv"
          />
        </div>
      )}
    </ChartCard>
  )
}

export function LogitHistogram({ logits, height = 220 }: { logits: number[]; height?: number }) {
  const themeVersion = useThemeVersion()
  const has = logits.length > 0
  const { ref } = usePlotly(() => logitHistogramFigure(logits), [logits, themeVersion])
  return (
    <div role="img" aria-label={`Histogram of ${logits.length} overfitting logits`} data-testid="logit-histogram">
      <PlotFrame
        plotRef={ref}
        height={height}
        hasData={has}
        emptyText="No overfitting logits for this run."
        pngName="optimiser-overfitting-logits"
        csv={has ? () => logitCsv(logits) : undefined}
        csvName="optimiser-pbo-logits.csv"
      />
    </div>
  )
}

/** Horizontal gauge 0..1 with a marker at `pbo`, the three zones tinted, and a 0.5 reference line. The value is printed too (not colour alone). */
export function PboGauge({ pbo }: { pbo: number | null | undefined }) {
  const ok = typeof pbo === 'number' && Number.isFinite(pbo)
  const pct = ok ? Math.max(0, Math.min(1, pbo)) * 100 : 0
  return (
    <div data-testid="pbo-gauge" aria-label={ok ? `Probability of Backtest Overfitting ${fmtRatio(pbo, 3)}` : 'Probability of Backtest Overfitting not available'} role="img" className="mt-1">
      <div className="relative flex h-2 overflow-visible rounded-sm">
        <span className="h-full rounded-l-sm bg-gain-soft" style={{ width: '20%' }} />
        <span className="h-full bg-warning-soft" style={{ width: '30%' }} />
        <span className="h-full flex-1 rounded-r-sm bg-loss-soft" />
        {ok && (
          <span
            className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-accent bg-surface"
            style={{ left: `${pct}%` }}
          />
        )}
        <span className="absolute -bottom-1 -top-1 w-px bg-line-strong" style={{ left: '50%' }} title="0.5" />
      </div>
      <div className="mt-2 flex justify-between text-xs text-muted">
        <span>0</span>
        <span>0.5 = coin flip</span>
        <span>1</span>
      </div>
    </div>
  )
}
