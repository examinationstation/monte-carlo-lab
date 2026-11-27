import { Layers3 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { ChartCard, type ChartMode } from '../../components'
import { modelName } from '../../lib/words'
import { readThemeTokens, useThemeVersion } from '../plotTheme'
import { usePlotly, usePlotlyReady } from '../usePlotly'
import { fanSummary, quantileFan2dFigure, quantileFan3dFigure, quantileFanGrid } from './fan3d'
import type { Series } from './helpers'

/** Quantile fan of one model's final-origin forecast: 2D bands, or a 3D surface of horizon x quantile level x price. */
export function QuantileFanCard({ series, isSample, symbol, runLabel }: { series: Series[]; isSample?: boolean; symbol?: string; runLabel?: string }) {
  const themeV = useThemeVersion()
  const ready = usePlotlyReady()
  const names = series.map((s) => s.model)
  const [sel, setSel] = useState('')
  const [picked, setPicked] = useState<ChartMode | null>(null)
  const model = names.includes(sel) ? sel : (names.find((n) => n !== 'random_walk') ?? names[0] ?? '')
  const grid = useMemo(() => quantileFanGrid(series.find((s) => s.model === model)), [series, model])

  const p3 = usePlotly(
    () => (mode === '3d' ? quantileFan3dFigure(model, grid, readThemeTokens()) : null),
    [grid, model, themeV, picked],
  )
  const mode: ChartMode = p3.webgl ? (picked ?? '3d') : '2d'
  const p2 = usePlotly(
    () => (mode === '2d' ? quantileFan2dFigure(model, grid, readThemeTokens()) : null),
    [grid, model, themeV, picked, p3.webgl],
  )
  const shown = model ? modelName(model) : ''
  const summary = fanSummary(shown, grid)

  return (
    <ChartCard
      title="Quantile fan"
      icon={Layers3}
      testId="quantile-fan"
      subtitle={`${shown || 'A model'}: how the 5% to 95% range widens with the horizon.`}
      info="Final origin forecast. Each row is a quantile level the model produced (5%, 25%, point forecast, 75%, 95%). The surface height is the forecast price at that horizon. A wider gap between the ridge and the edge means more uncertainty. Drag to rotate in 3D."
      summary={summary}
      mode={mode}
      onModeChange={setPicked}
      modeLabels={{ '2d': '2D bands', '3d': '3D surface' }}
      disable3d={p3.webgl ? false : 'needs WebGL'}
      cameraRef={p3.ref}
      cameraPresets
      isSample={isSample}
      galleryOrigin={{ symbol, runLabel }}
      galleryTitle={shown ? `Quantile fan of ${shown}` : 'Quantile fan'}
      height={400}
      toolbar={
        names.length > 1 ? (
          <label className="flex items-center gap-1.5 text-xs text-muted">
            Fan model
            <select className="field !w-auto !py-1 text-sm" value={model} onChange={(e) => setSel(e.target.value)}>
              {names.map((n) => <option key={n} value={n}>{modelName(n)}</option>)}
            </select>
          </label>
        ) : null
      }
    >
      {({ height }) => (
        <div style={{ position: 'relative' }}>
          {!grid && <div className="grid place-items-center text-sm text-muted" style={{ height }}>No quantile data</div>}
          {grid && !ready && (
            <div role="status" aria-label="Loading chart" className="absolute inset-0 grid place-items-center text-sm text-muted">Loading chart...</div>
          )}
          <div ref={p3.ref} role="img" aria-label={summary} data-testid="fan-3d" style={{ width: '100%', height, display: grid && mode === '3d' ? 'block' : 'none' }} />
          <div ref={p2.ref} role="img" aria-label={summary} data-testid="fan-2d" style={{ width: '100%', height, display: grid && mode === '2d' ? 'block' : 'none' }} />
        </div>
      )}
    </ChartCard>
  )
}
