import { useMemo, useRef, useState } from 'react'
import { api, ApiError, type SimRequest } from '../../api/client'
import { EmptyState, ErrorState, Skeleton, WarningList } from '../../components'
import { useResultStore } from '../../state/resultStore'
import { RegimeShareChart } from '../../charts/RegimeChart'
import { RegimePriceChart, TransitionChart } from '../../charts/regime/Charts'
import { alignHistory, parseRegimes, stateRows } from '../../charts/regime/figures'

const pct = (v: number | null, digits = 1) => (v === null || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(digits)}%`)

/** Same symbol, horizon and paths as the last run, engine HMM. Plain pseudo-random so the engine's capability flags never block it. */
export function hmmRequest(base: SimRequest): SimRequest {
  const { engine_params: _drop, ...rest } = base
  void _drop
  return { ...rest, engine: 'hmm', qmc: false, antithetic: false, copula_symbols: [] }
}

export default function RegimeView() {
  const lastSim = useResultStore((s) => s.lastSim)
  const setLastSim = useResultStore((s) => s.setLastSim)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const ctl = useRef<AbortController | null>(null)

  const info = useMemo(() => parseRegimes(lastSim?.regimes as Record<string, unknown> | null | undefined), [lastSim])
  const history = useMemo(
    () => (info && lastSim ? alignHistory(info, lastSim.history_dates ?? [], lastSim.history_close ?? []) : null),
    [info, lastSim],
  )

  const runHmm = async () => {
    if (!lastSim) return
    ctl.current?.abort()
    ctl.current = new AbortController()
    setBusy(true)
    setError(null)
    try {
      const r = await api.simulate(hmmRequest(lastSim.request as SimRequest), ctl.current.signal)
      setLastSim(r)
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, e instanceof Error ? e.message : String(e)))
    } finally {
      setBusy(false)
    }
  }

  const goSimulate = () => {
    location.hash = '#/simulate'
  }

  if (!lastSim) {
    return (
      <EmptyState
        title="No simulation yet"
        hint="The Regime view reads the last run from the Simulate view. Run a simulation first (the HMM engine fits the regimes)."
        action={
          <button type="button" className="glass cursor-pointer px-3 py-1 text-sm" style={{ color: 'var(--accent)' }} onClick={goSimulate}>
            Go to Simulate
          </button>
        }
      />
    )
  }

  const runButton = (label: string) => (
    <button
      type="button"
      className="glass cursor-pointer px-3 py-1 text-sm font-semibold"
      style={{ color: 'var(--accent)', opacity: busy ? 0.6 : 1 }}
      disabled={busy}
      onClick={() => void runHmm()}
    >
      {label}
    </button>
  )

  if (busy && !info) return <Skeleton lines={6} height={40} label="Fitting the HMM and simulating" />

  if (!info) {
    return (
      <div className="flex flex-col gap-3">
        {error && <ErrorState title="HMM run failed" detail={error.message} onRetry={() => void runHmm()} />}
        <EmptyState
          title="The last run was not an HMM run"
          hint={`Regimes come from the HMM engine only; the last run used engine "${lastSim.engine}". Run the same symbol (${lastSim.data.symbol}) with the HMM engine to see the regimes. The result becomes the current simulation.`}
          action={runButton(`Run HMM on ${lastSim.data.symbol}`)}
        />
      </div>
    )
  }

  const ppy = lastSim.data.periods_per_year
  const rows = stateRows(info, ppy)
  const warnings = [...new Set([...(lastSim.data.warnings ?? []), ...(lastSim.warnings ?? [])])]
  const hist = history ?? { dates: [], close: [], states: [] }

  return (
    <div className="flex flex-col gap-3" data-testid="regime-view">
      {lastSim.data.is_sample && (
        <div role="alert" className="rounded-lg px-3 py-2 text-sm font-bold tracking-wider" style={{ background: 'var(--c1)', color: '#000' }}>
          SAMPLE DATA — synthetic series, not real market prices
        </div>
      )}
      {error && <ErrorState title="HMM run failed" detail={error.message} onRetry={() => void runHmm()} />}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">
          {lastSim.data.symbol} regimes ({info.labels.length} states, engine {lastSim.engine})
        </h2>
        {runButton('Re-run HMM')}
      </div>

      <section className="glass p-3" aria-label="Price by regime">
        <h3 className="mb-1 text-sm font-semibold">Price history by most likely state</h3>
        <RegimePriceChart history={hist} labels={info.labels} isSample={lastSim.data.is_sample} />
        {hist.dates.length < info.history_states.length && (
          <p className="mt-1 text-xs" style={{ color: 'var(--text-dim)' }}>
            Showing the last {hist.dates.length.toLocaleString('en-US')} of {info.history_states.length.toLocaleString('en-US')} fitted bars (the API sends a bounded price history).
          </p>
        )}
      </section>

      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
        <section className="glass p-3" aria-label="Transition matrix">
          <h3 className="mb-1 text-sm font-semibold">Transition matrix (one bar)</h3>
          <TransitionChart matrix={info.transition_matrix} labels={info.labels} />
        </section>

        <section className="glass overflow-x-auto p-3" aria-label="State table">
          <h3 className="mb-1 text-sm font-semibold">States</h3>
          <table className="w-full text-sm" data-testid="state-table">
            <thead>
              <tr style={{ color: 'var(--text-dim)' }} className="text-left text-xs">
                <th className="py-1 pr-2">State</th>
                <th className="py-1 pr-2">Mean (annualised)</th>
                <th className="py-1 pr-2">Vol (annualised)</th>
                <th className="py-1 pr-2">History share</th>
                <th className="py-1">End share (forecast)</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label} data-testid="state-row">
                  <th scope="row" className="py-1 pr-2 text-left font-medium">{r.label}</th>
                  <td className="py-1 pr-2 tabular-nums">{r.meanAnn === null ? '—' : `${r.meanAnn >= 0 ? '+' : '−'}${pct(Math.abs(r.meanAnn))}`}</td>
                  <td className="py-1 pr-2 tabular-nums">{pct(r.volAnn)}</td>
                  <td className="py-1 pr-2 tabular-nums">{pct(r.historyShare)}</td>
                  <td className="py-1 tabular-nums">{pct(r.endShare)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs" style={{ color: 'var(--text-dim)' }}>
            Mean and volatility are annualised from per-bar log-return estimates (mean × {ppy}, vol × √{ppy}). Labels are the ones the API assigns from the fitted mean and volatility; they describe the fit, not a forecast.
          </p>
        </section>
      </div>

      <section className="glass p-3" aria-label="Forward regime share">
        <h3 className="mb-1 text-sm font-semibold">Forward regime share (share of simulated paths in each state)</h3>
        <RegimeShareChart labels={info.labels} futureDates={lastSim.future_dates} regimeShare={info.regime_share} height={360} />
      </section>
      <WarningList warnings={warnings} />
    </div>
  )
}
