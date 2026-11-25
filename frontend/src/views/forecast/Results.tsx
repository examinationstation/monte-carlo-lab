import type { ReactNode } from 'react'
import type { Forecast } from '../../api/client'
import { WarningList } from '../../components'
import { CrpsHorizonChart, ModelsVsActualChart, PitChart } from '../../charts/forecast/ForecastCharts'
import { ExportTable } from '../../charts/forecast/ExportTable'
import {
  LEADERBOARD_HEADERS, allWarnings, analyseSignificance, conformalRows, leaderboardCsv, leaderboardRows, sortScores,
} from '../../charts/forecast/helpers'
import { Drilldown } from './Drilldown'

function Panel({ title, children, note }: { title: string; children: ReactNode; note?: ReactNode }) {
  return (
    <section className="glass grid gap-2 p-4" aria-label={title} style={{ gridTemplateColumns: "minmax(0, 1fr)", minWidth: 0 }}>
      <h2 className="text-base font-semibold">{title}</h2>
      {note != null && <p className="text-xs" style={{ color: 'var(--text-dim)' }}>{note}</p>}
      {children}
    </section>
  )
}

export function Results({ f }: { f: Forecast }) {
  const scores = sortScores(f.scores)
  const sig = analyseSignificance(scores)
  const warnings = allWarnings(f)
  const models = scores.map((s) => s.model)
  const weights = Object.entries(f.ensemble_weights ?? {})
  return (
    <div className="grid gap-4" data-testid="forecast-results" style={{ gridTemplateColumns: "minmax(0, 1fr)", minWidth: 0 }}>
      <div className="flex flex-wrap items-center gap-3 text-sm" style={{ color: 'var(--text-dim)' }}>
        <span>{f.data.symbol} · {f.data.source} · {f.data.first} to {f.data.last} · {f.data.n_bars} bars</span>
        {f.data.is_sample && <span style={{ background: 'var(--c1)', color: '#000', fontWeight: 700, fontSize: 11, letterSpacing: 1, padding: '2px 8px', borderRadius: 6 }}>SAMPLE</span>}
        <span>{`${(f.runtime_ms / 1000).toFixed(1)} s`}</span>
      </div>
      <WarningList warnings={warnings} defaultOpen />

      <Panel title="Models vs actual" note="Final-origin forecast: line = point forecast, dark band = 50% interval, light band = 90% interval. Click a legend entry to hide or show a model.">
        <ModelsVsActualChart actualDates={f.actual_dates} actual={f.actual} series={f.series} holdoutStart={f.holdout_start} models={models} isSample={f.data.is_sample} />
      </Panel>

      <Panel title="CRPS leaderboard" note="Lower CRPS is better. Errors are on cumulative log returns over the horizon; MAPE is on price. DM = Diebold-Mariano test against random walk (HAC lag h-1).">
        <p data-testid="significance-summary" className="text-sm">
          {sig.summary || 'Models marked "significantly better" have DM p < 0.05 and a lower CRPS than random walk.'}
        </p>
        <p className="text-xs">Lower CRPS alone is not evidence; see the DM test.</p>
        <ExportTable testId="leaderboard" name="crps-leaderboard" headers={LEADERBOARD_HEADERS} rows={leaderboardRows(scores, sig)} csv={() => leaderboardCsv(scores, sig)} />
        {weights.length > 0 && (
          <p className="text-xs" style={{ color: 'var(--text-dim)' }}>
            Ensemble weights: {weights.map(([k, v]) => `${k} ${v.toFixed(3)}`).join(', ')}
          </p>
        )}
      </Panel>

      <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 380px), 1fr))", minWidth: 0 }}>
        <Panel title="PIT histogram" note="A calibrated forecast gives a flat histogram (dashed line). U-shape: bands too narrow. Hump: too wide.">
          <PitChart scores={scores} />
        </Panel>
        <Panel title="CRPS by horizon">
          <CrpsHorizonChart scores={scores} />
        </Panel>
      </div>

      <Panel title="Conformal status" note="Conformal recalibration needs at least 20 prior origins; earlier origins are scored raw.">
        <ExportTable testId="conformal-table" name="conformal-status" headers={['Model', 'Status']} rows={conformalRows(scores, f.request.conformal !== false)} />
      </Panel>

      <Panel title="Per-origin drill-down" note="Losses for each rolling origin, fetched a page at a time from the stored run.">
        <Drilldown key={f.run_id} runId={f.run_id} models={models} />
      </Panel>
    </div>
  )
}
