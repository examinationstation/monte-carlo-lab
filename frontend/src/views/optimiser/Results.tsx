import {
  BarChart3, Combine, Hourglass, Medal, ScanSearch, Sigma, TriangleAlert, Trophy, Mountain, FlaskConical,
} from 'lucide-react'
import type { OptimiseResult } from '../../api/client'
import { LogitHistogram, PboGauge, SurfaceChart } from '../../charts/optimiser'
import { Badge, ChartCard, Icon, InfoTip, SampleBadge, Section, StatTile, WarningList, type StatTileProps } from '../../components'
import { TrialsTable } from './TrialsTable'

const f = (v: number | null | undefined, d = 3) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(d) : null)

export type Verdict = 'plateau' | 'spike' | 'undefined'

export function verdict(plateau: number | null | undefined): Verdict {
  if (typeof plateau !== 'number' || !Number.isFinite(plateau)) return 'undefined'
  return plateau < 0.5 ? 'spike' : 'plateau'
}

/** Reasons the API flagged overfitting, derived from numbers it returned. */
export function overfitReasons(r: Pick<OptimiseResult, 'plateau_score' | 'oos_value' | 'best_value'>): string[] {
  const out: string[] = []
  if (verdict(r.plateau_score) === 'spike') {
    out.push(`The best cell is an isolated spike: its neighbours score a median of ${f(r.plateau_score, 2)} of the best (below 0.5).`)
  }
  if (typeof r.oos_value === 'number' && r.oos_value < 0 && typeof r.best_value === 'number' && r.best_value > 0) {
    out.push(`The best in-sample configuration loses money on the held-out tail (OOS ${f(r.oos_value)} vs in-sample ${f(r.best_value)}).`)
  }
  return out
}

/** Plain-English tooltips for every optimiser metric. */
export const OPT_HELP = {
  best: 'The setting that scored highest on the data it was tuned on. Treat it as a candidate, not a result: the best of many tries is partly luck.',
  inSample: 'The objective (for example Sharpe) of the best setting, measured on the same data it was picked from. Always flattering.',
  oos: 'The same best setting scored on the final slice of history that was held out and never used for tuning. This is the honest number: it should stay close to the in-sample value.',
  psr: 'Probabilistic Sharpe: the chance that the true Sharpe is above zero, given the length of the test and how fat-tailed returns are. Near 95% or more is convincing.',
  dsr: 'Deflated Sharpe: the probability the edge is real after allowing for how many settings were tried. More trials means a bigger penalty.',
  minTrl: 'Minimum track record length: how many bars of history you need before the Sharpe is statistically distinguishable from zero.',
  pbo: 'Probability of backtest overfitting: how often the best in-sample setting lands in the bottom half out of sample. Below 0.2 is low; above 0.5 means likely overfit.',
  plateau: 'How robust the best result is to small changes. The score is the median neighbour value divided by the best value. Near 1 is a broad plateau; below 0.5 is an isolated spike.',
} as const

function Tile(p: StatTileProps) {
  return <StatTile testId="metric-card" {...p} />
}

export function OptimiseResults({ r }: { r: OptimiseResult }) {
  const v = verdict(r.plateau_score)
  const reasons = overfitReasons(r)
  const nParams = Object.keys(r.request.space).length
  const projection = r.warnings.filter((w) => /more than 2 parameters/i.test(w))
  const oosNote = typeof r.oos_value === 'number' && r.oos_value < 0 && typeof r.best_value === 'number' && r.best_value > 0
  const nBars = r.data.n_bars
  const minTrl = r.min_track_record_length
  const enough = typeof minTrl === 'number' && Number.isFinite(minTrl) ? nBars >= minTrl : null
  const params = Object.entries(r.best_params)
  const bestText = params.map(([k, val]) => `${k}=${String(val)}`).join(', ')
  const sample = r.data.is_sample
  const probTone = (x: number | null | undefined): StatTileProps['tone'] => (typeof x !== 'number' || !Number.isFinite(x) ? 'neutral' : x >= 0.95 ? 'up' : x < 0.5 ? 'warn' : 'neutral')
  const verdictTone = v === 'plateau' ? 'up' : v === 'spike' ? 'down' : 'neutral'
  return (
    <div className="grid min-w-0 gap-5" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }} data-testid="optimise-results">
      <Section id="warnings" title="Warnings" className="grid min-w-0 gap-5" reveal={false}>
      {sample && (
        <div role="alert" data-testid="sample-banner" className="glass flex flex-wrap items-center gap-2 px-4 py-3 text-sm font-semibold text-warn" style={{ borderColor: 'color-mix(in srgb, var(--warn) 55%, transparent)' }}>
          <SampleBadge />
          SAMPLE data: synthetic prices, not a real market.
        </div>
      )}
      {r.overfit_warning && (
        <div role="alert" data-testid="overfit-banner" className="glass p-4" style={{ border: '2px solid color-mix(in srgb, var(--down) 70%, transparent)' }}>
          <p className="flex items-center gap-2 text-base font-bold text-down">
            <Icon icon={TriangleAlert} size={18} />
            <span>
              <span aria-hidden="true">{'⚠ '}</span>Overfit warning: do not trust the best parameters.
            </span>
          </p>
          <ul className="mt-2 list-disc pl-5 text-sm">
            {reasons.length > 0 ? reasons.map((x) => <li key={x}>{x}</li>) : <li>The API flagged this run as likely overfit.</li>}
          </ul>
        </div>
      )}

      </Section>

      <Section id="surface" title="Surface and verdict" className="grid min-w-0 gap-5" reveal={false}>
      <section className="glass grid min-w-0 gap-3 p-4 sm:p-5" aria-label="Plateau or spike" data-testid="plateau-verdict">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <Icon icon={Mountain} size={16} className="text-accent" />
            Plateau vs spike
            <InfoTip text={OPT_HELP.plateau} />
          </h3>
          <Badge tone={verdictTone}>
            <span data-testid="verdict-label" className="text-sm">
              {v === 'plateau' ? 'Plateau (robust)' : v === 'spike' ? 'Isolated spike (fragile)' : 'Undefined'}
            </span>
          </Badge>
          <span data-testid="plateau-score" className="num text-sm font-semibold">score {f(r.plateau_score, 2) ?? '—'}</span>
        </div>
        <p className="text-xs text-muted">
          Score = median neighbour / best. Below 0.5 is an isolated spike.
          {v === 'undefined' && ' Undefined when the best value is not positive or it has no scored neighbours.'}
        </p>
      </section>

      {nParams > 2 && (
        <div role="note" data-testid="projection-note" className="glass px-4 py-3 text-sm" style={{ borderColor: 'color-mix(in srgb, var(--warn) 55%, transparent)' }}>
          {projection[0] ?? 'The space has more than 2 parameters: the surface shows the best value over the hidden ones.'} (max-projection onto{' '}
          {r.surface ? `${r.surface.x_param} and ${r.surface.y_param}` : 'the two axes'})
        </div>
      )}

      <SurfaceChart surface={r.surface ?? null} isSample={sample} />
      </Section>

      <Section id="key-numbers" title="Key numbers" className="grid min-w-0 gap-5" reveal={false}>
      <section className="glass grid min-w-0 gap-3 p-4 sm:p-5" aria-label="Best configuration" data-testid="best-config">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Icon icon={Medal} size={16} className="text-accent" />
          Best configuration found
          <span className="text-xs font-normal text-muted">(in-sample; check OOS below)</span>
        </h3>
        {params.length === 0 ? (
          <p className="text-sm text-muted">No parameters.</p>
        ) : (
          <ul className="flex flex-wrap gap-2" aria-label={`Best params: ${bestText}`}>
            {params.map(([k, val]) => (
              <li key={k}>
                <Badge tone="accent" className="num text-sm">
                  {k} = {typeof val === 'number' ? String(+val.toPrecision(6)) : String(val)}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div data-testid="cards-row" className="grid min-w-0 grid-cols-1 gap-3 min-[480px]:grid-cols-2 min-[900px]:grid-cols-3 min-[1280px]:grid-cols-6">
        <>
          <Tile label="Best in-sample value" icon={Trophy} value={r.best_value} format={(n) => n.toFixed(3)} tone="accent" help={OPT_HELP.inSample} countUp />
          <Tile
            label="OOS value"
            icon={FlaskConical}
            value={r.oos_value}
            format={(n) => n.toFixed(3)}
            tone={oosNote ? 'down' : 'neutral'}
            help={OPT_HELP.oos}
            hint={
              oosNote ? (
                <span role="note" data-testid="oos-note" className="text-down">
                  OOS is negative while in-sample is positive: the edge did not survive out of sample.
                </span>
              ) : undefined
            }
            countUp
          />
          <Tile label="PSR" icon={Sigma} value={r.probabilistic_sharpe} format={(n) => n.toFixed(3)} tone={probTone(r.probabilistic_sharpe)} help={OPT_HELP.psr} countUp />
          <Tile
            label="DSR"
            icon={Sigma}
            value={r.deflated_sharpe}
            format={(n) => n.toFixed(3)}
            tone={probTone(r.deflated_sharpe)}
            help={`${OPT_HELP.dsr} Deflated by ${r.n_trials} trials. Tried in this run: ${r.trials.length}. Distinct configurations logged for this symbol and strategy: ${r.n_trials_logged}. Requested n_trials: ${r.request.n_trials}.`}
            countUp
          />
          <Tile
            label="MinTRL (bars)"
            icon={Hourglass}
            value={minTrl}
            format={(n) => n.toFixed(0)}
            tone={enough === null ? 'neutral' : enough ? 'up' : 'warn'}
            help={OPT_HELP.minTrl}
            hint={
              <span data-testid="mintrl-vs-bars">
                vs {nBars} bars available{enough === null ? '' : enough ? ': enough data' : ': not enough data'}
              </span>
            }
          />
          <Tile label="PBO" icon={ScanSearch} value={r.pbo} format={(n) => n.toFixed(2)} tone={typeof r.pbo === 'number' ? (r.pbo < 0.2 ? 'up' : r.pbo <= 0.5 ? 'warn' : 'down') : 'neutral'} help={OPT_HELP.pbo} hint={<PboGauge pbo={r.pbo} />} />
        </>
      </div>
      <ul className="grid gap-1 text-xs text-muted" data-testid="trial-counts">
        <li data-testid="count-tried">Tried in this run: {r.trials.length}</li>
        <li data-testid="count-logged">Distinct configurations logged for this symbol and strategy: {r.n_trials_logged}</li>
        <li data-testid="count-dsr">DSR deflated by: {r.n_trials} trials</li>
      </ul>
      </Section>

      <Section id="overfitting" title="Overfitting" className="grid min-w-0 gap-5" reveal={false}>
      {r.pbo_logits.length > 0 && (
        <ChartCard
          title="PBO logit distribution"
          ariaLabel="PBO logits"
          icon={Combine}
          subtitle="Splits by how the in-sample winner ranked out of sample."
          info="A logit at or below zero means the in-sample winner ranked in the bottom half out of sample. If much of the histogram sits left of the dashed line, the winner was probably luck."
          isSample={sample}
          fullscreenable={false}
        >
          <LogitHistogram logits={r.pbo_logits} />
        </ChartCard>
      )}

      <WarningList warnings={[...new Set([...r.data.warnings, ...r.warnings])]} />
      </Section>

      <Section id="trials" title="Trial log" reveal={false}>
        <TrialsTable trials={r.trials} runId={r.run_id} />
      </Section>
      <p className="text-xs text-muted">
        <Icon icon={BarChart3} size={12} className="mr-1 inline" />
        Research and education tool, not investment advice. Searching many configurations inflates in-sample results.
      </p>
    </div>
  )
}
