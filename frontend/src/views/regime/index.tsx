import { useEffect, useMemo, type ReactNode } from 'react'
import { ArrowRight, CalendarClock, Gauge, Layers, Radar, RefreshCw, Repeat2, Shuffle, Table2, Timer, TriangleAlert, Waves } from 'lucide-react'
import { api, type SimRequest, type SimResult } from '../../api/client'
import { useJob } from '../../api/useJob'
import { estimateSimulate, SYNC_MAX_SECONDS } from '../useSimulate'
import {
  Button, ChartCard, EmptyState, ErrorState, InfoTip, JobProgress, Notice, PageHeader, SampleBadge, Section, StatCard, StatGrid, TableCard, WarningList,
} from '../../components'
import { useResultStore } from '../../state/resultStore'
import { RegimeShareChart, regimeColor, regimeName } from '../../charts/RegimeChart'
import { RegimePriceChart, RegimeScatterChart, TransitionChart } from '../../charts/regime/Charts'
import { ROLL_WINDOW, cloudSummary, expectedDuration, regimeCloud } from '../../charts/regime/cloud'
import { alignHistory, parseRegimes, stateRows } from '../../charts/regime/figures'
import { useThemeTokens } from '../../charts/plotTheme'
import { fmtInt, fmtNumber, fmtPct } from '../../lib/format'
import { engineName, plainWords } from '../../lib/words'
import { friendlyError } from '../simulate/friendlyError'

const pct = (v: number | null) => fmtPct(v)

/** Plain-English explanations of every metric on this page. */
const HELP = {
  states: 'The hidden Markov model sorts every past day into one of a few hidden market moods (regimes), each with its own typical return and volatility.',
  latest: 'The regime the model thinks the market was in on the most recent bar of history.',
  stay: 'Chance that the next bar is in the same regime as this one. Close to 100% means regimes are sticky.',
  duration: 'On average, how many bars the market stays in this regime once it gets there: 1 divided by (1 minus the chance of staying).',
  mean: 'Average log return per bar in this regime, scaled up to a year (mean times periods per year). It describes the fitted past, it is not a forecast.',
  vol: 'Typical swing size in this regime, scaled up to a year (volatility times the square root of periods per year). Higher means a stormier market.',
  history: 'The share of historical bars the model put in this regime.',
  end: 'The share of simulated paths that are in this regime on the last forecast day.',
  transition: 'Each row is where the market is now; each cell is the chance of being in the column regime on the next bar. Strong diagonals mean regimes persist.',
  share: 'On each forecast day, the share of simulated paths currently in each regime. The bands always add up to 100%.',
  returns: `Every dot is one trading bar. Left to right is time and up and down is that bar’s return. Colour and shape show the regime the model assigned. Hover a dot to see the volatility of the last ${ROLL_WINDOW} bars. Calm regimes should sit close to zero and stormy ones should swing wider.`,
}

/** Same symbol, horizon and paths as the last run, engine HMM. Plain pseudo-random so the engine's capability flags never block it. */
export function hmmRequest(base: SimRequest): SimRequest {
  const { engine_params: _drop, ...rest } = base
  void _drop
  return { ...rest, engine: 'hmm', qmc: false, antithetic: false, copula_symbols: [] }
}

const Th = ({ children, help }: { children: ReactNode; help: string }) => (
  <th scope="col" className="text-left align-bottom">
    <span className="inline-flex items-center gap-1">
      {children}
      <InfoTip text={help} />
    </span>
  </th>
)

const SampleBanner = () => (
  <Notice icon={TriangleAlert} tone="warning" role="alert">
    SAMPLE DATA: synthetic series, not real market prices
  </Notice>
)

export default function RegimeView() {
  const lastSim = useResultStore((s) => s.lastSim)
  const setLastSim = useResultStore((s) => s.setLastSim)
  const tokens = useThemeTokens()

  const info = useMemo(() => parseRegimes(lastSim?.regimes as Record<string, unknown> | null | undefined), [lastSim])
  const history = useMemo(
    () => (info && lastSim ? alignHistory(info, lastSim.history_dates ?? [], lastSim.history_close ?? []) : null),
    [info, lastSim],
  )
  const ppy = lastSim?.data.periods_per_year ?? 252
  const cloud = useMemo(() => (history ? regimeCloud(history, ppy) : []), [history, ppy])

  // Same estimate, sync or background path as the Path Fan, so a big last run does not hit a permanent 422.
  const job = useJob<SimRequest, SimResult>({
    estimate: estimateSimulate,
    run: api.simulate,
    runBackground: api.simulateBackground,
    fetchResult: (id) => api.run<SimResult>(id) as Promise<SimResult>,
    label: 'Regimes',
    syncMaxSeconds: SYNC_MAX_SECONDS,
  })
  const busy = job.status === 'estimating' || job.status === 'running' || job.status === 'cancelling'
  const error = job.status === 'error' ? job.error : null
  const { result: jobResult } = job
  useEffect(() => {
    if (jobResult) setLastSim(jobResult)
  }, [jobResult, setLastSim])
  const runHmm = () => {
    if (!lastSim || busy) return
    void job.start(hmmRequest(lastSim.request as SimRequest))
  }
  const cancel = () => job.cancel()

  const goSimulate = () => {
    location.hash = '#/simulate'
  }

  if (!lastSim) {
    return (
      <div className="grid min-w-0 gap-6" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
        <PageHeader view="regime" />
        <EmptyState
          icon={Radar}
          title="No simulation yet"
          hint="Reads your last run. Run a simulation first with the Hidden Markov Regimes engine, which fits the regimes."
          actions={[{ label: 'Go to Simulate', icon: ArrowRight, onClick: goSimulate }]}
        />
      </div>
    )
  }

  const sampleBadge = lastSim.data.is_sample ? <SampleBadge /> : undefined
  const progress = busy && (
    <JobProgress label="Regimes" pct={job.runId ? job.progress.pct : null} stage={job.runId && job.progress.stage ? job.progress.stage : 'Fitting the regimes and simulating'} onCancel={cancel} />
  )

  if (!info) {
    return (
      <div className="grid min-w-0 gap-6" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
        <PageHeader view="regime" chips={sampleBadge} />
        {progress}
        {error && <ErrorState title="The regime run failed" detail={friendlyError(error.message)} onRetry={() => runHmm()} />}
        {/* Hidden while a run is in flight: a second click would restart it (A5-6). */}
        {!busy && (
          <EmptyState
            icon={Radar}
            title="The last run did not use the Hidden Markov Regimes engine"
            hint={`Regimes come from the Hidden Markov Regimes engine only; the last run used ${engineName(lastSim.engine)}. Run the same symbol (${lastSim.data.symbol}) with that engine to see the regimes. The result becomes the current simulation.`}
            actions={[{ label: `Run Hidden Markov Regimes on ${lastSim.data.symbol}`, icon: Waves, onClick: () => runHmm() }]}
          />
        )}
      </div>
    )
  }

  const rows = stateRows(info, ppy)
  const warnings = [...new Set([...(lastSim.data.warnings ?? []), ...(lastSim.warnings ?? [])])].map((w) => plainWords(w))
  const hist = history ?? { dates: [], close: [], states: [] }
  const latest = hist.states.length ? hist.states[hist.states.length - 1] : info.history_states[info.history_states.length - 1]
  const latestLabel = latest === undefined ? null : (info.labels[latest] ?? null)
  const stay = latest === undefined ? null : (info.transition_matrix[latest]?.[latest] ?? null)
  const dur = latest === undefined ? null : expectedDuration(info.transition_matrix, latest)
  const isSample = lastSim.data.is_sample
  const origin = { symbol: lastSim.data.symbol, runLabel: `${engineName(lastSim.engine)}, ${fmtInt(lastSim.n_paths)} paths, ${lastSim.horizon_days} days` }
  const meanText = (v: number | null) => fmtPct(v, { sign: 'always' })
  const ledgerColumns = [
    { key: 'state', label: 'State' },
    { key: 'mean', label: 'Mean as a yearly figure', align: 'right' as const },
    { key: 'vol', label: 'Volatility as a yearly figure', align: 'right' as const },
    { key: 'history', label: 'Share of history', align: 'right' as const },
    { key: 'end', label: 'Share at the end of the forecast', align: 'right' as const },
  ]
  const ledgerRows = rows.map((r) => ({ state: regimeName(r.label), mean: meanText(r.meanAnn), vol: pct(r.volAnn), history: pct(r.historyShare), end: pct(r.endShare) }))

  return (
    <div className="grid min-w-0 gap-6" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }} data-testid="regime-view">
      <PageHeader
        view="regime"
        chips={sampleBadge}
        actions={
          <Button icon={RefreshCw} loading={busy} onClick={() => runHmm()}>
            Run the regimes again
          </Button>
        }
      />
      {isSample && <SampleBanner />}
      {progress}
      {error && <ErrorState title="The regime run failed" detail={friendlyError(error.message)} onRetry={() => runHmm()} />}

      <Section id="regime-key" title="Key numbers" icon={Gauge} reveal={false} className="grid min-w-0 gap-5">
      <p className="text-sm text-muted" data-testid="regime-heading">
        {lastSim.data.symbol} · {info.labels.length} states
      </p>

      <StatGrid>
        <StatCard label="States fitted" value={info.labels.length} icon={Layers} tone="accent" countUp help={HELP.states} />
        <StatCard label="Latest state" value={latestLabel === null ? null : regimeName(latestLabel)} icon={Radar} tone="accent" help={HELP.latest} />
        <StatCard label="Chance it stays" value={stay} format={(v) => pct(v)} icon={Repeat2} tone="gain" help={HELP.stay} />
        <StatCard label="Typical stay" value={dur} format={(v) => `${fmtNumber(v, { dp: 1 })} bars`} icon={Timer} tone="warning" help={HELP.duration} />
      </StatGrid>
      </Section>

      <Section id="regime-price" title="Price history" icon={Radar} reveal={false}>
      <ChartCard
        title="Price by regime"
        ariaLabel="Price by regime"
        info="Price history coloured by the most likely state. Each stretch of the line takes the colour (and dash style) of the regime the model thinks the market was in."
        icon={Radar}
        isSample={isSample}
        galleryOrigin={origin}
        summary={`Price history by state, ${hist.dates.length} bars.`}
        footer={
          hist.dates.length < info.history_states.length ? (
            <span>Showing the last {fmtInt(hist.dates.length)} of {fmtInt(info.history_states.length)} fitted bars (the API sends a bounded price history).</span>
          ) : undefined
        }
        testId="price-card"
      >
        {({ height }) => <RegimePriceChart history={hist} labels={info.labels} height={height} />}
      </ChartCard>
      </Section>

      <Section id="regime-returns" title="Returns by state" icon={Layers} reveal={false}>
      <ChartCard
        title="Returns by regime"
        ariaLabel="Returns by regime"
        info={HELP.returns}
        icon={Layers}
        isSample={isSample}
        galleryOrigin={origin}
        summary={cloudSummary(cloud, info.labels)}
        height={360}
        testId="returns-card"
      >
        {({ height }) => <RegimeScatterChart points={cloud} labels={info.labels} height={height} isSample={isSample} />}
      </ChartCard>
      </Section>

      <Section id="regime-states" title="States" icon={Shuffle} reveal={false}>
      <div className="grid min-w-0 gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))' }}>
        <ChartCard title="Transition matrix" ariaLabel="Transition matrix" info={`Chance of moving from the row regime to the column regime in one bar. ${HELP.transition}`} icon={Shuffle} height={340} fullscreenable={false} isSample={isSample} galleryOrigin={origin}>
          {({ height }) => <TransitionChart matrix={info.transition_matrix} labels={info.labels} height={height} />}
        </ChartCard>

        <TableCard
          title="States"
          ariaLabel="State table"
          info="What each regime looks like in the fitted history. Labels come from the fitted mean and volatility of each state. They describe the fit, not a forecast."
          icon={Table2}
          columns={ledgerColumns}
          rows={ledgerRows}
          isSample={isSample}
          galleryOrigin={origin}
          testId="state-card"
          footer={
            <p className="flex items-center gap-1">
              Yearly: mean times {ppy}, volatility times the square root of {ppy}.
              <InfoTip text="Mean and volatility are annualised from per bar log returns. Labels are the ones the API assigns from the fitted mean and volatility of each state. They describe the fit, not a forecast." />
            </p>
          }
        >
          <div className="ledger-wrap" style={{ maxHeight: 420 }}>
            <table className="ledger num" data-testid="state-table" aria-label="State table">
              <thead>
                <tr>
                  <Th help="The regime name the API assigned from its mean and volatility.">State</Th>
                  <Th help={HELP.mean}>Mean as a yearly figure</Th>
                  <Th help={HELP.vol}>Volatility as a yearly figure</Th>
                  <Th help={HELP.history}>Share of history</Th>
                  <Th help={HELP.end}>Share at the end of the forecast</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.label} data-testid="state-row">
                    <th scope="row" className="text-left font-medium">
                      <span className="inline-flex items-center gap-2">
                        <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: regimeColor(r.label, i, tokens) }} />
                        {regimeName(r.label)}
                      </span>
                    </th>
                    <td className="num-cell">{meanText(r.meanAnn)}</td>
                    <td className="num-cell">{pct(r.volAnn)}</td>
                    <td className="num-cell">{pct(r.historyShare)}</td>
                    <td className="num-cell">{pct(r.endShare)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </TableCard>
      </div>
      </Section>

      <Section id="regime-forward" title="Outlook" icon={CalendarClock} reveal={false} className="grid min-w-0 gap-5">
      <ChartCard
        title="Forward regime share"
        ariaLabel="Forward regime share"
        info={`${HELP.share} Each band is the share of simulated paths in one state.`}
        icon={CalendarClock}
        isSample={isSample}
        galleryOrigin={origin}
        height={360}
      >
        {({ height }) => <RegimeShareChart labels={info.labels} futureDates={lastSim.future_dates} regimeShare={info.regime_share} height={height} />}
      </ChartCard>
      <WarningList warnings={warnings} />
      </Section>
    </div>
  )
}

