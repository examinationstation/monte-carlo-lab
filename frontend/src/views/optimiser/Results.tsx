import {
  BarChart3, Combine, Hourglass, Medal, ScanSearch, Sigma, TriangleAlert, Trophy, Mountain, FlaskConical,
} from 'lucide-react'
import type { OptimiseResult } from '../../api/client'
import { LogitHistogram, PboGauge, SurfaceChart } from '../../charts/optimiser'
import { Badge, ChartCard, Icon, InfoTip, Plate, SampleBadge, Section, StatTile, WarningList, type StatTileProps } from '../../components'
import { fmtRange, metricName, objectiveName, plainWords, strategyName, methodName } from '../../lib/words'
import { paramLabel } from '../backtest/catalog'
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
    out.push(`The best configuration on the tuning data loses money on the held out tail (out of sample ${f(r.oos_value)?.replace('-', '−')} versus ${f(r.best_value)} on the tuning data).`)
  }
  return out
}

/** Plain English tooltips for every optimiser metric. */
export const OPT_HELP = {
  best: 'The setting that scored highest on the data it was tuned on. Treat it as a candidate, not a result: the best of many tries is partly luck.',
  inSample: 'The objective (for example Sharpe) of the best setting, measured on the same data it was picked from. Always flattering.',
  oos: 'The same best setting scored on the final slice of history that was held out and never used for tuning. This is the honest number: it should stay close to the value on the tuning data.',
  psr: 'Probabilistic Sharpe: the chance that the true Sharpe is above zero, given the length of the test and how heavy the tails of returns are. Near 95% or more is convincing.',
  dsr: 'Deflated Sharpe: the probability the edge is real after allowing for how many settings were tried. More trials means a bigger penalty.',
  minTrl: 'Minimum track record length: how many bars of history you need before the Sharpe is statistically distinguishable from zero.',
  pbo: 'Probability of backtest overfitting: how often the best setting on the tuning data lands in the bottom half out of sample. Below 0.2 is low; above 0.5 means likely overfit.',
  plateau: 'How robust the best result is to small changes. The score is the median neighbour value divided by the best value. Near 1 is a broad plateau; below 0.5 is an isolated spike.',
} as const

function Tile(p: StatTileProps) {
  return <StatTile testId="metric-card" {...p} />
}

const FACE = 'grid min-w-0 gap-3 !p-4 !pt-8 sm:!p-5 sm:!pt-9'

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
  const bestText = params.map(([k, val]) => `${paramLabel(k)} ${typeof val === 'number' ? String(+val.toPrecision(6)) : String(val)}`).join(', ')
  const sample = r.data.is_sample
  const origin = {
    symbol: r.data.symbol,
    runLabel: `${strategyName(r.request.strategy)} with ${methodName(r.request.method)}, ${objectiveName(r.request.objective)}`,
  }
  const probTone = (x: number | null | undefined): StatTileProps['tone'] => (typeof x !== 'number' || !Number.isFinite(x) ? 'neutral' : x >= 0.95 ? 'up' : x < 0.5 ? 'warn' : 'neutral')
  const verdictTone = v === 'plateau' ? 'up' : v === 'spike' ? 'down' : 'neutral'
  return (
    <div className="grid min-w-0 gap-5" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }} data-testid="optimise-results">
      <Section id="warnings" title="Warnings" icon={TriangleAlert} className="grid min-w-0 gap-5" reveal={false}>
        {sample && (
          <div role="alert" data-testid="sample-banner" className="glass flex flex-wrap items-center gap-2 px-4 py-3 text-sm font-semibold text-warn">
            <SampleBadge />
            SAMPLE data: synthetic prices, not a real market.
          </div>
        )}
        {r.overfit_warning && (
          <div role="alert" data-testid="overfit-banner" className="glass p-4" style={{ outline: '2px solid color-mix(in srgb, var(--down) 70%, transparent)', outlineOffset: '-2px' }}>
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

      <Section id="surface" title="Surface and verdict" icon={Mountain} className="grid min-w-0 gap-5" reveal={false}>
        <Plate label="Plateau or spike" icon={Mountain} level={3} tone={verdictTone} testId="plateau-verdict" bodyClassName={FACE}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="flex items-center gap-2 text-sm font-semibold">
              Verdict
              <InfoTip text={OPT_HELP.plateau} />
            </span>
            <Badge tone={verdictTone}>
              <span data-testid="verdict-label" className="text-sm">
                {v === 'plateau' ? 'Plateau (robust)' : v === 'spike' ? 'Isolated spike (fragile)' : 'Undefined'}
              </span>
            </Badge>
            <span data-testid="plateau-score" className="num text-sm font-semibold">score {f(r.plateau_score, 2) ?? 'not available'}</span>
          </div>
          <p className="text-xs text-muted">
            Score = median neighbour / best. Below 0.5 is an isolated spike.
            {v === 'undefined' && ' Undefined when the best value is not positive or it has no scored neighbours.'}
          </p>
        </Plate>

        {nParams > 2 && (
          <div role="note" data-testid="projection-note" className="glass px-4 py-3 text-sm" style={{ outline: '1px solid color-mix(in srgb, var(--warn) 55%, transparent)', outlineOffset: '-1px' }}>
            {plainWords(projection[0] ?? 'The space has more than 2 parameters: the surface shows the best value over the hidden ones.', false)} (maximum projection onto{' '}
            {r.surface ? `${paramLabel(r.surface.x_param)} and ${paramLabel(r.surface.y_param)}` : 'the two axes'})
          </div>
        )}

        <SurfaceChart surface={r.surface ?? null} isSample={sample} origin={origin} />
      </Section>

      <Section id="key-numbers" title="Key numbers" icon={Trophy} className="grid min-w-0 gap-5" reveal={false}>
        <Plate label="Best configuration found" icon={Medal} level={3} testId="best-config" bodyClassName={FACE}>
          <p className="text-xs text-muted">Found on the tuning data; check the out of sample value below.</p>
          {params.length === 0 ? (
            <p className="text-sm text-muted">No parameters.</p>
          ) : (
            <ul className="flex flex-wrap gap-2" aria-label={`Best parameters: ${bestText}`}>
              {params.map(([k, val]) => (
                <li key={k}>
                  <Badge tone="accent" className="num text-sm">
                    {paramLabel(k)} {typeof val === 'number' ? String(+val.toPrecision(6)) : String(val)}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </Plate>

        <div data-testid="cards-row" className="grid min-w-0 grid-cols-1 gap-3 min-[480px]:grid-cols-2 min-[900px]:grid-cols-3 min-[1280px]:grid-cols-6">
          <>
            <Tile label="Best value on the tuning data" icon={Trophy} value={r.best_value} format={(n) => n.toFixed(3)} tone="accent" help={OPT_HELP.inSample} countUp />
            <Tile
              label="Out of sample value"
              icon={FlaskConical}
              value={r.oos_value}
              format={(n) => n.toFixed(3).replace('-', '−')}
              tone={oosNote ? 'down' : 'neutral'}
              help={OPT_HELP.oos}
              hint={
                oosNote ? (
                  <span role="note" data-testid="oos-note" className="text-down">
                    The out of sample value is negative while the value on the tuning data is positive: the edge did not survive out of sample.
                  </span>
                ) : undefined
              }
              countUp
            />
            <Tile label={metricName('psr')} icon={Sigma} value={r.probabilistic_sharpe} format={(n) => n.toFixed(3)} tone={probTone(r.probabilistic_sharpe)} help={OPT_HELP.psr} countUp />
            <Tile
              label={metricName('deflated_sharpe')}
              icon={Sigma}
              value={r.deflated_sharpe}
              format={(n) => n.toFixed(3)}
              tone={probTone(r.deflated_sharpe)}
              help={`${OPT_HELP.dsr} Deflated by ${r.n_trials} trials. Tried in this run: ${r.trials.length}. Distinct configurations logged for this symbol and strategy: ${r.n_trials_logged}. Requested number of trials: ${r.request.n_trials}.`}
              countUp
            />
            <Tile
              label={`${metricName('min_trl')} (bars)`}
              icon={Hourglass}
              value={minTrl}
              format={(n) => n.toFixed(0)}
              tone={enough === null ? 'neutral' : enough ? 'up' : 'warn'}
              help={OPT_HELP.minTrl}
              hint={
                <span data-testid="mintrl-vs-bars">
                  versus {nBars} bars available{enough === null ? '' : enough ? ': enough data' : ': not enough data'}
                </span>
              }
            />
            <Tile label={metricName('pbo')} icon={ScanSearch} value={r.pbo} format={(n) => n.toFixed(2)} tone={typeof r.pbo === 'number' ? (r.pbo < 0.2 ? 'up' : r.pbo <= 0.5 ? 'warn' : 'down') : 'neutral'} help={OPT_HELP.pbo} hint={<PboGauge pbo={r.pbo} />} />
          </>
        </div>
        <ul className="grid gap-1 text-xs text-muted" data-testid="trial-counts">
          <li data-testid="count-tried">Tried in this run: {r.trials.length}</li>
          <li data-testid="count-logged">Distinct configurations logged for this symbol and strategy: {r.n_trials_logged}</li>
          <li data-testid="count-dsr">Deflated by the Deflated Sharpe Ratio: {r.n_trials} trials</li>
        </ul>
        <p className="text-xs text-muted">{`Data: ${r.data.symbol}, ${fmtRange(r.data.first, r.data.last)}, ${nBars.toLocaleString()} bars.`}</p>
      </Section>

      <Section id="overfitting" title="Overfitting" icon={Combine} className="grid min-w-0 gap-5" reveal={false}>
        {r.pbo_logits.length > 0 && (
          <ChartCard
            title="Overfitting logit distribution"
            ariaLabel="Overfitting logits"
            icon={Combine}
            subtitle="Splits by how the winner on the tuning data ranked out of sample."
            info="A logit at or below zero means the winner on the tuning data ranked in the bottom half out of sample. If much of the histogram sits left of the dashed line, the winner was probably luck."
            isSample={sample}
            galleryOrigin={origin}
            fullscreenable={false}
          >
            <LogitHistogram logits={r.pbo_logits} />
          </ChartCard>
        )}

        <WarningList warnings={[...new Set([...r.data.warnings, ...r.warnings])].map((w) => plainWords(w, false))} />
      </Section>

      <Section id="trials" title="Trial log" icon={BarChart3} reveal={false}>
        <TrialsTable trials={r.trials} runId={r.run_id} isSample={sample} origin={origin} />
      </Section>
      <p className="text-xs text-muted">
        <Icon icon={BarChart3} size={12} className="mr-1 inline" />
        Research and education tool, not investment advice. Searching many configurations inflates results on the tuning data.
      </p>
    </div>
  )
}
