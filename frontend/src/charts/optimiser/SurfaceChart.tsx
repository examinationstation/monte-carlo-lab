import { useState } from 'react'
import { usePlotly } from '../usePlotly'
import { useThemeVersion } from '../plotTheme'
import { PlotFrame } from '../common'
import { Segmented } from '../../components'
import {
  logitCsv,
  logitHistogramFigure,
  surface3dFigure,
  surfaceCsv,
  surfaceHasData,
  surfaceHeatmapFigure,
  type SurfaceData,
} from './figures'

export type SurfaceMode = '2d' | '3d'

export function SurfaceChart({ surface, height = 420 }: { surface: SurfaceData | null | undefined; height?: number }) {
  const [mode, setMode] = useState<SurfaceMode>('2d')
  const themeVersion = useThemeVersion()
  const has = surfaceHasData(surface)
  const { ref } = usePlotly(() => (mode === '2d' ? surfaceHeatmapFigure(surface) : surface3dFigure(surface)), [surface, mode, themeVersion])
  const summary = has
    ? `Parameter surface of ${surface!.x_param} by ${surface!.y_param}, ${surface!.xs.length} by ${surface!.ys.length} cells`
    : 'Parameter surface (no data)'
  return (
    <div role="img" aria-label={summary} data-testid="surface-chart" data-mode={mode}>
      <PlotFrame
        plotRef={ref}
        height={height}
        hasData={has}
        emptyText="No surface: the search space needs at least one parameter with finite trial values."
        testId="surface-plot"
        pngName="optimiser-surface"
        csv={has ? () => surfaceCsv(surface!) : undefined}
        csvName="optimiser-surface.csv"
        left={
          <Segmented
            label="Surface view"
            value={mode}
            onChange={(v) => setMode(v as SurfaceMode)}
            options={[
              { value: '2d', label: '2D heatmap' },
              { value: '3d', label: '3D surface' },
            ]}
          />
        }
      />
    </div>
  )
}

export function LogitHistogram({ logits, height = 200 }: { logits: number[]; height?: number }) {
  const themeVersion = useThemeVersion()
  const has = logits.length > 0
  const { ref } = usePlotly(() => logitHistogramFigure(logits), [logits, themeVersion])
  return (
    <div role="img" aria-label={`Histogram of ${logits.length} PBO logits`} data-testid="logit-histogram">
      <PlotFrame
        plotRef={ref}
        height={height}
        hasData={has}
        emptyText="No PBO logits for this run."
        pngName="optimiser-pbo-logits"
        csv={has ? () => logitCsv(logits) : undefined}
        csvName="optimiser-pbo-logits.csv"
      />
    </div>
  )
}

/** Horizontal gauge 0..1 with a marker at `pbo` and a 0.5 reference line. Value is also printed (not colour alone). */
export function PboGauge({ pbo }: { pbo: number | null | undefined }) {
  const ok = typeof pbo === 'number' && Number.isFinite(pbo)
  const pct = ok ? Math.max(0, Math.min(1, pbo)) * 100 : 0
  return (
    <div data-testid="pbo-gauge" aria-label={ok ? `PBO ${pbo!.toFixed(2)}` : 'PBO unavailable'} role="img">
      <div style={{ position: 'relative', height: 10, borderRadius: 5, background: 'var(--panel-border)' }}>
        {ok && <div style={{ width: `${pct}%`, height: '100%', borderRadius: 5, background: 'var(--accent)' }} />}
        <div style={{ position: 'absolute', left: '50%', top: -3, bottom: -3, width: 2, background: 'var(--text)' }} title="0.5" />
      </div>
      <div className="mt-1 flex justify-between text-xs" style={{ color: 'var(--text-dim)' }}>
        <span>0</span>
        <span>0.5 = coin flip</span>
        <span>1</span>
      </div>
    </div>
  )
}
