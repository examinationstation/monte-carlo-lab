import { Activity, BarChart3, Clock, Crown, Database, History, Info, ListOrdered, Scale, ShieldCheck, Sparkles, Target } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Forecast } from '../../api/client'
import { Badge, ChartCard, Icon, Notice, SampleBadge, Section, StatGrid, StatTile, WarningList } from '../../components'
import { CrpsHorizonChart, ModelsVsActualChart, PitChart } from '../../charts/forecast/ForecastCharts'
import { ExportTable } from '../../charts/forecast/ExportTable'
import { QuantileFanCard } from '../../charts/forecast/QuantileFan'
import {
  LEADERBOARD_HEADERS, allWarnings, analyseSignificance, conformalRows, countBeating, crpsImprovement, fmt, leaderboardCsv, leaderboardRows, sortScores,
} from '../../charts/forecast/helpers'
import { Drilldown } from './Drilldown'
import { Leaderboard } from './Leaderboard'

function Panel({ title, icon, children, note }: { title: string; icon: Parameters<typeof Icon>[0]['icon']; children: ReactNode; note?: ReactNode }) {
  return (
    <section className="glass grid min-w-0 gap-3 p-4 sm:p-5" aria-label={title} style={{ gridTemplateColumns: 'minmax(0, 1fr)', minWidth: 0 }}>
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Icon icon={icon} size={18} className="text-accent" />
          <span>{title}</span>
        </h2>
        {note != null && <p className="mt-0.5 text-xs text-muted">{note}</p>}
      </div>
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
  const counts = countBeating(scores, sig)
  const best = scores.find((s) => Number.isFinite(s.crps ?? NaN))
  const gain = crpsImprovement(scores)
  const rwWins = best?.model === 'random_walk'
  return (
    <div className="grid min-w-0 gap-5" data-testid="forecast-results" style={{ gridTemplateColumns: 'minmax(0, 1fr)', minWidth: 0 }}>
      <Section id="key-numbers" title="Key numbers" className="grid min-w-0 gap-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted">
        <Badge tone="accent" icon={Database}>{f.data.symbol}</Badge>
        <span className="num min-w-0 [overflow-wrap:anywhere]">{f.data.source} · {f.data.first} to {f.data.last} · {f.data.n_bars} bars</span>
        {f.data.is_sample && <SampleBadge />}
        <span className="num inline-flex items-center gap-1"><Icon icon={Clock} size={14} />{`${(f.runtime_ms / 1000).toFixed(1)} s`}</span>
      </div>
      <StatGrid>
        <StatTile
          testId="stat-best" label="Best model by CRPS" icon={Crown} tone={rwWins ? 'warn' : 'accent'} value={best?.model ?? null}
          hint={best ? <span className="num">{`CRPS ${fmt(best.crps)}`}</span> : undefined}
          help="CRPS scores the whole forecast range, not just the middle: lower means the model's probabilities were closer to what happened."
        />
        <StatTile
          testId="stat-beating" label="Models beating random walk" icon={ShieldCheck} tone={counts.beating > 0 ? 'up' : 'warn'}
          value={counts.compared > 0 ? `${counts.beating} of ${counts.compared}` : null}
          hint="lower CRPS than random walk"
          help="Random walk just says tomorrow looks like today, with noise. Beating it on CRPS is the minimum bar; most models fail it."
        />
        <StatTile
          testId="stat-significant" label="Significantly better" icon={Scale} tone={counts.significant > 0 ? 'up' : 'neutral'}
          value={counts.compared > 0 ? `${counts.significant} of ${counts.compared}` : null}
          hint="Diebold-Mariano p under 0.05"
          help="A lower CRPS can be luck. The Diebold-Mariano test asks whether the gap is bigger than luck would explain."
        />
        <StatTile
          testId="stat-gain" label="Best gain vs random walk" icon={Target} tone={gain && gain.value > 0 ? 'up' : 'warn'}
          value={gain ? gain.value : null} format={(n) => `${n >= 0 ? '+' : ''}${(n * 100).toFixed(1)}%`}
          hint={gain ? <span className="num">{gain.model}</span> : undefined}
          help="How much lower the best non-baseline model's CRPS is than random walk's. Negative means even the best model lost."
        />
      </StatGrid>
      </Section>

      <Section id="warnings" title="Warnings" className="grid min-w-0 gap-5" reveal={false}>
      <WarningList warnings={warnings} defaultOpen />
      <Notice icon={Info} testId="honesty-note">
        <strong className="text-ink">Random walk is the baseline, and most models do not beat it.</strong>{' '}
        A lower score on one holdout is not evidence of skill. This is research and education, not investment advice.
      </Notice>
      </Section>

      <Section id="forecasts" title="Forecasts" className="grid min-w-0 gap-5" reveal={false}>

      <ChartCard
        title="Models vs actual"
        icon={Activity}
        subtitle="Final-origin forecast: line = point, dark band = 50%, light band = 90%."
        info="Click a legend entry to hide or show a model. The solid line is what the price really did. Each coloured fan is one model's forecast made from the last origin. A good model's bands contain the real line about as often as the band claims."
        isSample={f.data.is_sample}
        height={440}
      >
        {({ height }) => (
          <ModelsVsActualChart actualDates={f.actual_dates} actual={f.actual} series={f.series} holdoutStart={f.holdout_start} models={models} height={height} />
        )}
      </ChartCard>

      <QuantileFanCard series={f.series} isSample={f.data.is_sample} />
      </Section>

      <Section id="leaderboard" title="Leaderboard" reveal={false}>
      <Panel
        title="CRPS leaderboard"
        icon={ListOrdered}
        note="Lower CRPS is better. DM = Diebold-Mariano test vs random walk."
      >
        <p data-testid="significance-summary" className="text-sm">
          {sig.summary || 'Models marked "significantly better" have DM p < 0.05 and a lower CRPS than random walk.'}
        </p>
        <p className="text-xs text-muted">Lower CRPS alone is not evidence; see the DM test.</p>
        {scores.length > 0 && <Leaderboard scores={scores} sig={sig} />}
        <details className="min-w-0" open>
          <summary className="cursor-pointer text-sm font-medium text-accent">Full table and export</summary>
          <div className="mt-3 min-w-0">
            <ExportTable testId="leaderboard" name="crps-leaderboard" headers={LEADERBOARD_HEADERS} rows={leaderboardRows(scores, sig)} csv={() => leaderboardCsv(scores, sig)} />
          </div>
        </details>
        {weights.length > 0 && (
          <p className="num text-xs text-muted">Ensemble weights: {weights.map(([k, v]) => `${k} ${v.toFixed(3)}`).join(', ')}</p>
        )}
      </Panel>
      </Section>

      <Section id="calibration" title="Calibration" className="grid min-w-0 gap-5" reveal={false}>
      <div className="grid min-w-0 gap-5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 380px), 1fr))', minWidth: 0 }}>
        <ChartCard title="PIT histogram" icon={BarChart3} subtitle="Flat is calibrated. U-shape: too narrow. Hump: too wide." info="A calibrated forecast gives a flat histogram (dashed line). PIT shows where each real outcome fell inside the model's forecast distribution. Flat means the probabilities were honest." isSample={f.data.is_sample} height={280}>
          {({ height }) => <PitChart scores={scores} height={height} />}
        </ChartCard>
        <ChartCard title="CRPS by horizon" icon={Sparkles} subtitle="Error grows with the horizon." isSample={f.data.is_sample} height={320}>
          {({ height }) => <CrpsHorizonChart scores={scores} height={height} />}
        </ChartCard>
      </div>

      <Panel title="Conformal status" icon={ShieldCheck} note="Needs at least 20 prior origins; earlier ones are scored raw.">
        <ExportTable testId="conformal-table" name="conformal-status" headers={['Model', 'Status']} rows={conformalRows(scores, f.request.conformal !== false)} />
      </Panel>

      <Panel title="Per-origin drill-down" icon={History} note="Losses per rolling origin, paged from the stored run.">
        <Drilldown key={f.run_id} runId={f.run_id} models={models} />
      </Panel>
      </Section>
    </div>
  )
}
