import { useMemo, useState } from 'react'
import { ChartCard } from '../../components'
import { modelName } from '../../lib/words'
import { readThemeTokens, useThemeVersion } from '../plotTheme'
import { usePlotly, usePlotlyReady } from '../usePlotly'
import { fanSummary, quantileFan2dFigure, quantileFanGrid } from './fan'
import type { Series } from './helpers'

/** Quantile fan of one model's final-origin forecast: 2D bands around the point forecast. */
export function QuantileFanCard({ series, isSample, symbol, runLabel }: { series: Series[]; isSample?: boolean; symbol?: string; runLabel?: string }) {
  const themeV = useThemeVersion()
  const ready = usePlotlyReady()
  const names = series.map((s) => s.model)
  const [sel, setSel] = useState('')
  const model = names.includes(sel) ? sel : (names.find((n) => n !== 'random_walk') ?? names[0] ?? '')
  const grid = useMemo(() => quantileFanGrid(series.find((s) => s.model === model)), [series, model])
  const p2 = usePlotly(() => quantileFan2dFigure(model, grid, readThemeTokens()), [grid, model, themeV])
  const shown = model ? modelName(model) : ''
  const summary = fanSummary(shown, grid)

  return (
    <ChartCard
      title="Quantile fan"
      testId="quantile-fan"
      info="How the 5% to 95% range widens with the horizon, from the final origin forecast. The dark band is the middle 50% (25% to 75%), the light band is the 90% range (5% to 95%) and the line is the point forecast. A wider band means more uncertainty."
      summary={summary}
      isSample={isSample}
      galleryOrigin={{ symbol, runLabel }}
      galleryTitle={shown ? `Quantile fan of ${shown}` : 'Quantile fan'}
      height={400}
      toolbar={
        names.length > 1 ? (
          <label className="flex min-w-0 items-center gap-2 text-xs text-muted">
            Fan model
            <select className="field !w-auto !py-1 text-sm" value={model} onChange={(e) => setSel(e.target.value)}>
              {names.map((n) => <option key={n} value={n}>{modelName(n)}</option>)}
            </select>
          </label>
        ) : null
      }
    >
      {({ height }) => (
        <div className="relative min-w-0">
          {!grid && <div className="grid place-items-center text-sm text-muted" style={{ height }}>No quantile data</div>}
          {grid && !ready && (
            <div role="status" aria-label="Loading chart" className="absolute inset-0 grid place-items-center text-sm text-muted">Loading chart...</div>
          )}
          <div ref={p2.ref} role="img" aria-label={summary} data-testid="fan-2d" style={{ width: '100%', height, display: grid ? 'block' : 'none' }} />
        </div>
      )}
    </ChartCard>
  )
}
