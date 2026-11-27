import { Mountain } from 'lucide-react'
import { useState } from 'react'
import { Badge, ChartCard, type ChartMode } from '../../components'
import { PlotFrame } from '../common'
import { paramLabel } from '../../views/backtest/catalog'
import { useThemeVersion } from '../plotTheme'
import { usePlotly } from '../usePlotly'
import {
  bestCell,
  logitCsv,
  logitHistogramFigure,
  surface3dFigure,
  surfaceCsv,
  surfaceHasData,
  surfaceHeatmapFigure,
  type SurfaceData,
} from './figures'

export type SurfaceMode = ChartMode

/**
 * The parameter surface as a card: a 2D heatmap or a 3D surface of the objective over the two searched parameters,
 * with Reset / Iso / Top / Side camera buttons in 3D.
 */
export function SurfaceChart({ surface, height = 460, isSample, origin }: { surface: SurfaceData | null | undefined; height?: number; isSample?: boolean; origin?: { symbol?: string; runLabel?: string } }) {
  const [mode, setMode] = useState<SurfaceMode>('2d')
  const themeVersion = useThemeVersion()
  const has = surfaceHasData(surface)
  const { ref } = usePlotly(() => (mode === '2d' ? surfaceHeatmapFigure(surface) : surface3dFigure(surface)), [surface, mode, themeVersion])
  const best = has ? bestCell(surface!.z) : null
  const summary = has
    ? `Parameter surface of ${paramLabel(surface!.x_param)} by ${paramLabel(surface!.y_param)}, ${surface!.xs.length} by ${surface!.ys.length} cells` +
      (best ? `. Best cell: ${paramLabel(surface!.x_param)} ${surface!.xs[best.ix]}, ${paramLabel(surface!.y_param)} ${surface!.ys[best.iy]}, value ${best.value.toFixed(3)}.` : '')
    : 'Parameter surface (no data)'
  return (
    <ChartCard
      title="Parameter surface"
      icon={Mountain}
      subtitle={has ? `${paramLabel(surface!.x_param)} by ${paramLabel(surface!.y_param)}: objective per cell tried.` : 'The objective over the searched parameters.'}
      info="A broad, gently sloping plateau means the result does not depend on exact settings. A single sharp spike means it probably does: that is what overfitting looks like. Switch to 3D to see the shape."
      testId="sec-surface"
      mode={mode}
      onModeChange={setMode}
      modeLabels={{ '2d': '2D heatmap', '3d': '3D surface' }}
      cameraRef={ref}
      cameraPresets
      isSample={isSample}
      galleryOrigin={origin}
      summary={summary}
      height={height}
      toolbar={has && best ? <Badge tone="accent">Best {+best.value.toPrecision(3)}</Badge> : undefined}
    >
      {({ height: h }) => (
        <div role="img" aria-label={summary} data-testid="surface-chart" data-mode={mode}>
          <PlotFrame
            plotRef={ref}
            height={h}
            hasData={has}
            emptyText="No surface: the search space needs at least one parameter with finite trial values."
            testId="surface-plot"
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
    <div data-testid="pbo-gauge" aria-label={ok ? `Probability of Backtest Overfitting ${pbo!.toFixed(2)}` : 'Probability of Backtest Overfitting not available'} role="img" className="mt-1">
      <div className="relative h-2.5 overflow-visible rounded-full" style={{ background: 'linear-gradient(90deg, color-mix(in srgb, var(--up) 55%, transparent) 0 20%, color-mix(in srgb, var(--warn) 55%, transparent) 20% 50%, color-mix(in srgb, var(--down) 55%, transparent) 50% 100%)' }}>
        {ok && (
          <span
            className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 shadow-lift"
            style={{ left: `${pct}%`, background: 'var(--text)', borderColor: 'var(--surface)' }}
          />
        )}
        <span className="absolute -bottom-1 -top-1 w-0.5" style={{ left: '50%', background: 'var(--text)', opacity: 0.7 }} title="0.5" />
      </div>
      <div className="mt-1.5 flex justify-between text-xs text-muted">
        <span>0</span>
        <span>0.5 = coin flip</span>
        <span>1</span>
      </div>
    </div>
  )
}
