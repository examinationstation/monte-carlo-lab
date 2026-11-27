import { Activity, BarChart3, Clock, Crown, Database, GitCompareArrows, History, Info, ListOrdered, Rows3, Scale, ShieldCheck, Sparkles, Target, TriangleAlert } from 'lucide-react'
import type { Forecast } from '../../api/client'
import { Badge, ChartCard, Icon, Notice, Plate, SampleBadge, Section, StatGrid, StatTile, TableCard, WarningList } from '../../components'
import { fmtRange, minus, modelName, sourceName } from '../../lib/words'
import { CrpsHorizonChart, ModelsVsActualChart, PitChart } from '../../charts/forecast/ForecastCharts'
import { ExportTable } from '../../charts/forecast/ExportTable'
import { QuantileFanCard } from '../../charts/forecast/QuantileFan'
import {
  LEADERBOARD_HEADERS, allWarnings, analyseSignificance, conformalRows, countBeating, crpsImprovement, fmt, forecastRunLabel, leaderboardCsv, leaderboardRows, sortScores,
} from '../../charts/forecast/helpers'
import { Drilldown } from './Drilldown'
import { Leaderboard, rankingRows } from './Leaderboard'

const FACE = 'grid min-w-0 gap-3 !p-4 !pt-8 sm:!p-5 sm:!pt-9'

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
  const origin = { symbol: f.data.symbol, runLabel: forecastRunLabel(f) }
  const ranking = rankingRows(scores, sig)
  return (
    <div className="grid min-w-0 gap-5" data-testid="forecast-results" style={{ gridTemplateColumns: 'minmax(0, 1fr)', minWidth: 0 }}>
      <Section id="key-numbers" title="Key numbers" icon={Crown} className="grid min-w-0 gap-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted">
          <Badge tone="accent" icon={Database}>{f.data.symbol}</Badge>
          <span className="num min-w-0 [overflow-wrap:anywhere]">{sourceName(f.data.source)} · {fmtRange(f.data.first, f.data.last)} · {f.data.n_bars.toLocaleString()} bars</span>
          {f.data.is_sample && <SampleBadge />}
          <span className="num inline-flex items-center gap-1"><Icon icon={Clock} size={14} />{`${(f.runtime_ms / 1000).toFixed(1)} seconds`}</span>
        </div>
        <StatGrid>
          <StatTile
            testId="stat-best" label="Best model by Continuous Ranked Probability Score" icon={Crown} tone={rwWins ? 'warn' : 'accent'} value={best ? modelName(best.model) : null}
            hint={best ? <span className="num">{`Score ${fmt(best.crps)}`}</span> : undefined}
            help="This score judges the whole forecast range, not just the middle: lower means the model's probabilities were closer to what happened."
          />
          <StatTile
            testId="stat-beating" label="Models beating Random Walk" icon={ShieldCheck} tone={counts.beating > 0 ? 'up' : 'warn'}
            value={counts.compared > 0 ? `${counts.beating} of ${counts.compared}` : null}
            hint="lower score than Random Walk"
            help="Random Walk just says tomorrow looks like today, with noise. Beating it on the score is the minimum bar; most models fail it."
          />
          <StatTile
            testId="stat-significant" label="Significantly better" icon={Scale} tone={counts.significant > 0 ? 'up' : 'neutral'}
            value={counts.compared > 0 ? `${counts.significant} of ${counts.compared}` : null}
            hint="Diebold Mariano p value under 0.05"
            help="A lower score can be luck. The Diebold Mariano test asks whether the gap is bigger than luck would explain."
          />
          <StatTile
            testId="stat-gain" label="Best gain over Random Walk" icon={Target} tone={gain && gain.value > 0 ? 'up' : 'warn'}
            value={gain ? gain.value : null} format={(n) => minus(`${n >= 0 ? '+' : ''}${(n * 100).toFixed(1)}%`)}
            hint={gain ? <span className="num">{modelName(gain.model)}</span> : undefined}
            help="How much lower the best other model's score is than Random Walk's. Negative means even the best model lost."
          />
        </StatGrid>
      </Section>

      <Section id="warnings" title="Warnings" icon={TriangleAlert} className="grid min-w-0 gap-5" reveal={false}>
        <WarningList warnings={warnings} defaultOpen />
        <Notice icon={Info} testId="honesty-note">
          <strong className="text-ink">Random walk is the baseline, and most models do not beat it.</strong>{' '}
          A lower score on one holdout is not evidence of skill. This is research and education, not investment advice.
        </Notice>
      </Section>

      <Section id="forecasts" title="Forecasts" icon={Activity} className="grid min-w-0 gap-5" reveal={false}>
        <ChartCard
          title="Models versus actual"
          icon={Activity}
          subtitle="Final origin forecast: the line is the point forecast, the dark band is 50 percent, the light band is 90 percent."
          info="Click a legend entry to hide or show a model. The solid line is what the price really did. Each coloured fan is one model's forecast made from the last origin. A good model's bands contain the real line about as often as the band claims."
          isSample={f.data.is_sample}
          galleryOrigin={origin}
          height={440}
        >
          {({ height }) => (
            <ModelsVsActualChart actualDates={f.actual_dates} actual={f.actual} series={f.series} holdoutStart={f.holdout_start} models={models} height={height} />
          )}
        </ChartCard>

        <QuantileFanCard series={f.series} isSample={f.data.is_sample} symbol={origin.symbol} runLabel={origin.runLabel} />
      </Section>

      <Section id="leaderboard" title="Leaderboard" icon={ListOrdered} className="grid min-w-0 gap-5" reveal={false}>
        <TableCard
          title="Model ranking"
          icon={ListOrdered}
          subtitle="Lower score is better. The Diebold Mariano test compares each model with Random Walk."
          columns={ranking.columns}
          rows={ranking.rows}
          isSample={f.data.is_sample}
          galleryOrigin={origin}
          testId="leaderboard-card"
        >
          <p data-testid="significance-summary" className="text-sm">
            {sig.summary || 'Models marked "significantly better" have a Diebold Mariano p value under 0.05 and a lower score than random walk.'}
          </p>
          <p className="text-xs text-muted">Lower score alone is not evidence; see the Diebold Mariano test.</p>
          {scores.length > 0 && <Leaderboard scores={scores} sig={sig} />}
          {weights.length > 0 && (
            <p className="num text-xs text-muted">Ensemble weights: {weights.map(([k, v]) => `${modelName(k)} ${v.toFixed(3)}`).join(', ')}</p>
          )}
        </TableCard>

        <ExportTable
          testId="leaderboard" title="Full results table" icon={Rows3} name="crps-leaderboard" headers={LEADERBOARD_HEADERS} rows={leaderboardRows(scores, sig)}
          csv={() => leaderboardCsv(scores, sig)} caption="Every score for every model, with the raw values in the CSV export."
          subtitle="All scores side by side, best first." isSample={f.data.is_sample} galleryOrigin={origin} numericFrom={1} maxHeight={360}
        />
      </Section>

      <Section id="calibration" title="Calibration" icon={BarChart3} className="grid min-w-0 gap-5" reveal={false}>
        <div className="grid min-w-0 gap-5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 380px), 1fr))', minWidth: 0 }}>
          <ChartCard
            title="Probability integral transform histogram"
            ariaLabel="Probability integral transform histogram (PIT histogram)"
            icon={BarChart3}
            subtitle="Flat is calibrated. A U shape means too narrow. A hump means too wide."
            info="A calibrated forecast gives a flat histogram (dashed line). The probability integral transform shows where each real outcome fell inside the model's forecast distribution. Flat means the probabilities were honest."
            isSample={f.data.is_sample}
            galleryOrigin={origin}
            height={280}
          >
            {({ height }) => <PitChart scores={scores} height={height} />}
          </ChartCard>
          <ChartCard
            title="Score by horizon"
            icon={Sparkles}
            subtitle="Error grows with the horizon."
            isSample={f.data.is_sample}
            galleryOrigin={origin}
            galleryTitle="Continuous Ranked Probability Score by horizon"
            height={320}
          >
            {({ height }) => <CrpsHorizonChart scores={scores} height={height} />}
          </ChartCard>
        </div>

        <ExportTable
          testId="conformal-table" title="Conformal status" icon={GitCompareArrows} name="conformal-status" headers={['Model', 'Status']}
          rows={conformalRows(scores, f.request.conformal !== false)} numericFrom={2}
          subtitle="Needs at least 20 prior origins; earlier ones are scored raw." isSample={f.data.is_sample} galleryOrigin={origin}
        />

        <Plate label="Drill down by origin" icon={History} level={3} bodyClassName={FACE}>
          <p className="text-xs text-muted">Losses at each rolling origin, paged from the stored run.</p>
          <Drilldown key={f.run_id} runId={f.run_id} models={models} />
        </Plate>
      </Section>
    </div>
  )
}
