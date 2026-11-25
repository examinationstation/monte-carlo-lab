import { useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, CalendarClock, Layers, Radar, RefreshCw, Repeat2, Shuffle, Table2, Timer, Waves } from 'lucide-react'
import { api, ApiError, type SimRequest } from '../../api/client'
import {
  Button, ChartCard, EmptyState, ErrorState, InfoTip, JobProgress, PageHeader, SampleBadge, Section, StatGrid, StatTile, WarningList, type ChartMode,
} from '../../components'
import { useResultStore } from '../../state/resultStore'
import { RegimeShareChart, regimeColor } from '../../charts/RegimeChart'
import { RegimeCloudChart, RegimePriceChart, TransitionChart } from '../../charts/regime/Charts'
import { ROLL_WINDOW, cloudSummary, expectedDuration, regimeCloud } from '../../charts/regime/cloud'
import { alignHistory, parseRegimes, stateRows } from '../../charts/regime/figures'
import { detectWebGL } from '../../charts/usePlotly'
import { useThemeTokens } from '../../charts/plotTheme'

const pct = (v: number | null, digits = 1) => (v === null || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(digits)}%`)

/** Plain-English explanations of every metric on this page. */
const HELP = {
  states: 'The hidden Markov model sorts every past day into one of a few hidden market moods (regimes), each with its own typical return and volatility.',
  latest: 'The regime the model thinks the market was in on the most recent bar of history.',
  stay: 'Chance that the next bar is in the same regime as this one. Close to 100% means regimes are sticky.',
  duration: 'On average, how many bars the market stays in this regime once it gets there: 1 / (1 − stay probability).',
  mean: 'Average log return per bar in this regime, scaled up to a year (mean × periods per year). It describes the fitted past, it is not a forecast.',
  vol: 'Typical swing size in this regime, scaled up to a year (vol × √periods per year). Higher means a stormier market.',
  history: 'The share of historical bars the model put in this regime.',
  end: 'The share of simulated paths that are in this regime on the last forecast day.',
  transition: 'Each row is where the market is now; each cell is the chance of being in the column regime on the next bar. Strong diagonals mean regimes persist.',
  share: 'On each forecast day, the share of simulated paths currently in each regime. The bands always add up to 100%.',
  cloud: `Every dot is one trading bar. Left to right is time, up and down is that bar’s return, and the height is the rolling volatility of the last ${ROLL_WINDOW} bars. Colour is the regime the model assigned. If the colours form separate clouds, the regimes capture real differences.`,
}

/** Same symbol, horizon and paths as the last run, engine HMM. Plain pseudo-random so the engine's capability flags never block it. */
export function hmmRequest(base: SimRequest): SimRequest {
  const { engine_params: _drop, ...rest } = base
  void _drop
  return { ...rest, engine: 'hmm', qmc: false, antithetic: false, copula_symbols: [] }
}

const Th = ({ children, help }: { children: ReactNode; help: string }) => (
  <th className="py-2 pr-3 text-left align-bottom text-xs font-semibold text-muted">
    <span className="inline-flex items-center gap-1">
      {children}
      <InfoTip text={help} />
    </span>
  </th>
)

export default function RegimeView() {
  const lastSim = useResultStore((s) => s.lastSim)
  const setLastSim = useResultStore((s) => s.setLastSim)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [mode, setMode] = useState<ChartMode>('2d')
  const ctl = useRef<AbortController | null>(null)
  const camera = useRef<HTMLDivElement | null>(null)
  const tokens = useThemeTokens()
  const webgl = useMemo(() => detectWebGL(), [])

  const info = useMemo(() => parseRegimes(lastSim?.regimes as Record<string, unknown> | null | undefined), [lastSim])
  const history = useMemo(
    () => (info && lastSim ? alignHistory(info, lastSim.history_dates ?? [], lastSim.history_close ?? []) : null),
    [info, lastSim],
  )
  const ppy = lastSim?.data.periods_per_year ?? 252
  const cloud = useMemo(() => (history ? regimeCloud(history, ppy) : []), [history, ppy])

  const runHmm = async () => {
    if (!lastSim) return
    ctl.current?.abort()
    const c = new AbortController()
    ctl.current = c
    setBusy(true)
    setError(null)
    try {
      const r = await api.simulate(hmmRequest(lastSim.request as SimRequest), c.signal)
      setLastSim(r)
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setError(e instanceof ApiError ? e : new ApiError(0, e instanceof Error ? e.message : String(e)))
    } finally {
      setBusy(false)
    }
  }
  const cancel = () => ctl.current?.abort()

  const goSimulate = () => {
    location.hash = '#/simulate'
  }

  if (!lastSim) {
    return (
      <div className="grid min-w-0 gap-5" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
        <PageHeader view="regime" />
        <EmptyState
          icon={Radar}
          title="No simulation yet"
          hint="Reads your last run. Run a simulation first (the HMM engine fits the regimes)."
          actions={[{ label: 'Go to Simulate', icon: ArrowRight, onClick: goSimulate }]}
        />
      </div>
    )
  }

  const sampleBadge = lastSim.data.is_sample ? <SampleBadge /> : undefined
  const progress = busy && (
    <JobProgress label="HMM" pct={null} stage="Fitting the HMM and simulating" onCancel={cancel} />
  )

  if (!info) {
    return (
      <div className="grid min-w-0 gap-5" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
        <PageHeader view="regime" chips={sampleBadge} />
        {progress}
        {error && <ErrorState title="HMM run failed" detail={error.message} onRetry={() => void runHmm()} />}
        <EmptyState
          icon={Radar}
          title="The last run was not an HMM run"
          hint={`Regimes come from the HMM engine only; the last run used engine "${lastSim.engine}". Run the same symbol (${lastSim.data.symbol}) with the HMM engine to see the regimes. The result becomes the current simulation.`}
          actions={[{ label: `Run HMM on ${lastSim.data.symbol}`, icon: Waves, onClick: () => void runHmm() }]}
        />
      </div>
    )
  }

  const rows = stateRows(info, ppy)
  const warnings = [...new Set([...(lastSim.data.warnings ?? []), ...(lastSim.warnings ?? [])])]
  const hist = history ?? { dates: [], close: [], states: [] }
  const latest = hist.states.length ? hist.states[hist.states.length - 1] : info.history_states[info.history_states.length - 1]
  const latestLabel = latest === undefined ? null : (info.labels[latest] ?? null)
  const stay = latest === undefined ? null : (info.transition_matrix[latest]?.[latest] ?? null)
  const dur = latest === undefined ? null : expectedDuration(info.transition_matrix, latest)
  const disable3d = !webgl ? 'Needs WebGL' : cloud.length === 0 ? 'Needs more history' : false
  const isSample = lastSim.data.is_sample

  return (
    <div className="grid min-w-0 gap-5" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }} data-testid="regime-view">
      <PageHeader
        view="regime"
        chips={sampleBadge}
        actions={
          <Button icon={RefreshCw} loading={busy} onClick={() => void runHmm()}>
            Re-run HMM
          </Button>
        }
      />
      {isSample && (
        <div role="alert" className="glass px-4 py-2 text-sm font-bold tracking-wider text-warn" style={{ borderColor: 'color-mix(in srgb, var(--warn) 45%, transparent)' }}>
          SAMPLE DATA — synthetic series, not real market prices
        </div>
      )}
      {progress}
      {error && <ErrorState title="HMM run failed" detail={error.message} onRetry={() => void runHmm()} />}

      <Section id="regime-key" title="Key numbers" reveal={false} className="grid min-w-0 gap-5">
      <p className="text-sm text-muted" data-testid="regime-heading">
        {lastSim.data.symbol} regimes ({info.labels.length} states, engine {lastSim.engine})
      </p>

      <StatGrid>
        <StatTile label="States fitted" value={info.labels.length} icon={Layers} tone="accent" countUp help={HELP.states} />
        <StatTile label="Latest state" value={latestLabel} icon={Radar} tone="info" help={HELP.latest} />
        <StatTile label="Chance it stays" value={stay} format={(v) => pct(v)} icon={Repeat2} tone="up" help={HELP.stay} />
        <StatTile label="Typical stay" value={dur} format={(v) => `${v.toFixed(1)} bars`} icon={Timer} tone="warn" help={HELP.duration} />
      </StatGrid>
      </Section>

      <Section id="regime-price" title="Price by regime" reveal={false}>
      <ChartCard
        title="Price by regime"
        ariaLabel="Price by regime"
        subtitle={mode === '3d' ? 'One dot per bar: time, return, rolling volatility.' : 'Price history coloured by the most likely state.'}
        info={mode === '3d' ? HELP.cloud : 'Each stretch of the price line is drawn in the colour (and dash style) of the regime the model thinks the market was in.'}
        icon={Radar}
        mode={mode}
        onModeChange={setMode}
        modeLabels={{ '2d': 'Price by state', '3d': 'Return × volatility' }}
        disable3d={disable3d}
        cameraRef={camera}
        cameraPresets
        isSample={isSample}
        summary={mode === '3d' ? cloudSummary(cloud, info.labels) : `Price history by state, ${hist.dates.length} bars.`}
        footer={
          hist.dates.length < info.history_states.length ? (
            <span>Showing the last {hist.dates.length.toLocaleString('en-US')} of {info.history_states.length.toLocaleString('en-US')} fitted bars (the API sends a bounded price history).</span>
          ) : undefined
        }
        testId="price-card"
      >
        {({ height }) =>
          mode === '3d' ? (
            <RegimeCloudChart points={cloud} labels={info.labels} height={height} cameraRef={camera} />
          ) : (
            <RegimePriceChart history={hist} labels={info.labels} height={height} />
          )
        }
      </ChartCard>
      </Section>

      <Section id="regime-states" title="States and transitions" reveal={false}>
      <div className="grid min-w-0 gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))' }}>
        <ChartCard title="Transition matrix (one bar)" ariaLabel="Transition matrix" subtitle="Chance of moving from row regime to column regime." info={HELP.transition} icon={Shuffle} height={340} fullscreenable={false}>
          {({ height }) => <TransitionChart matrix={info.transition_matrix} labels={info.labels} height={height} />}
        </ChartCard>

        <ChartCard title="States" ariaLabel="State table" subtitle="What each regime looks like in the fitted history." info="Labels come from the fitted mean and volatility of each state. They describe the fit, not a forecast." icon={Table2} fullscreenable={false} isSample={isSample}>
          <div className="max-w-full overflow-x-auto">
            <table className="num w-full text-sm" data-testid="state-table">
              <thead>
                <tr>
                  <Th help="The regime name the API assigned from its mean and volatility.">State</Th>
                  <Th help={HELP.mean}>Mean (annualised)</Th>
                  <Th help={HELP.vol}>Vol (annualised)</Th>
                  <Th help={HELP.history}>History share</Th>
                  <Th help={HELP.end}>End share (forecast)</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.label} data-testid="state-row" className="border-t border-line">
                    <th scope="row" className="py-2 pr-3 text-left font-medium">
                      <span className="inline-flex items-center gap-2">
                        <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: regimeColor(r.label, i, tokens) }} />
                        {r.label}
                      </span>
                    </th>
                    <td className="py-2 pr-3">{r.meanAnn === null ? '—' : `${r.meanAnn >= 0 ? '+' : '−'}${pct(Math.abs(r.meanAnn))}`}</td>
                    <td className="py-2 pr-3">{pct(r.volAnn)}</td>
                    <td className="py-2 pr-3">{pct(r.historyShare)}</td>
                    <td className="py-2">{pct(r.endShare)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 flex items-center gap-1 text-xs text-muted">
            Mean and volatility annualised from per-bar log returns (mean × {ppy}, vol × √{ppy}). Describes the fit, not a forecast.
            <InfoTip text="Labels are the ones the API assigns from the fitted mean and volatility of each state." />
          </p>
        </ChartCard>
      </div>
      </Section>

      <Section id="regime-forward" title="Forward regime share" reveal={false} className="grid min-w-0 gap-5">
      <ChartCard
        title="Forward regime share (share of simulated paths in each state)"
        ariaLabel="Forward regime share"
        subtitle="Mix of regimes across simulated paths over time."
        info={HELP.share}
        icon={CalendarClock}
        isSample={isSample}
        height={360}
      >
        {({ height }) => <RegimeShareChart labels={info.labels} futureDates={lastSim.future_dates} regimeShare={info.regime_share} height={height} />}
      </ChartCard>
      <WarningList warnings={warnings} />
      </Section>
    </div>
  )
}
