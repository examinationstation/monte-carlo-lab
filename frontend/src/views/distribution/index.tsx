import { useMemo, useState } from 'react'
import { EmptyState, MetricCard, NumberField, Segmented, WarningList } from '../../components'
import { DistributionChart } from '../../charts/distribution/DistributionChart'
import { histBinWidth, targetStopProbs, varCvar } from '../../charts/distribution/histMath'
import { useResultStore } from '../../state/resultStore'

const fmtPrice = (v: number) => (Number.isFinite(v) ? v.toLocaleString(undefined, { maximumFractionDigits: 2 }) : '—')
const fmtPct = (v: number | null | undefined, digits = 2) => (v == null || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(digits)}%`)
const PRESETS = [
  { value: '90', label: '90%' },
  { value: '95', label: '95%' },
  { value: '99', label: '99%' },
]

export default function DistributionView() {
  const sim = useResultStore((s) => s.lastSim)
  const [confPct, setConfPct] = useState(95)
  const [target, setTarget] = useState<number | null>(null)
  const [stop, setStop] = useState<number | null>(null)

  const hist = sim?.terminal_hist
  const S0 = sim?.S0 ?? NaN
  const vc = useMemo(() => (hist ? varCvar(hist, confPct / 100, S0) : null), [hist, confPct, S0])
  const probs = useMemo(() => (hist ? targetStopProbs(hist, target, stop) : null), [hist, target, stop])

  if (!sim || !hist || !vc || !probs) {
    return (
      <section aria-label="Distribution" className="grid gap-3">
        <h2 className="text-lg font-semibold">Distribution</h2>
        <EmptyState
          title="No simulation yet"
          hint="Run a simulation first, then come back to inspect the terminal price distribution."
          action={
            <button type="button" className="glass cursor-pointer px-3 py-1 text-sm" style={{ color: 'var(--accent)' }} onClick={() => { location.hash = '#/simulate' }}>
              Go to Simulate
            </button>
          }
        />
      </section>
    )
  }

  const binW = histBinWidth(hist)
  const setConf = (c: number) => setConfPct(Math.min(99.9, Math.max(80, Math.round(c * 1000) / 10)))
  const apiRef = confPct === 95 ? { v: sim.stats.var95, c: sim.stats.cvar95, tag: '95' } : confPct === 99 ? { v: sim.stats.var99, c: sim.stats.cvar99, tag: '99' } : null
  const agree = apiRef
    ? Math.abs(vc.varLoss - apiRef.v) * S0 <= binW / 2 && Math.abs(vc.cvarLoss - apiRef.c) * S0 <= binW / 2
    : null
  const touchSet = sim.request.target != null || sim.request.stop != null

  return (
    <section aria-label="Distribution" className="grid min-w-0 max-w-full gap-4">
      <div>
        <h2 className="text-lg font-semibold">Terminal distribution</h2>
        <p className="text-sm" style={{ color: 'var(--text-dim)' }}>
          {sim.data.symbol}, {sim.engine}, {sim.n_paths.toLocaleString()} paths over {sim.horizon_days} steps. Research and education only.
          Keyboard: Tab to the confidence slider, then use the arrow keys (0.1% steps). The VaR line can also be dragged on the chart.
        </p>
      </div>

      <div className="glass grid min-w-0 max-w-full gap-3 p-3" style={{ overflow: "hidden" }}>
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <Segmented label="Confidence preset" options={PRESETS} value={PRESETS.some((p) => Number(p.value) === confPct) ? String(confPct) : ''} onChange={(v) => setConfPct(Number(v))} />
          <label className="flex w-full min-w-0 flex-wrap items-center gap-2 text-sm md:flex-1">
            <span>Confidence level</span>
            <input
              type="range"
              aria-label="Confidence level"
              min={80}
              max={99.9}
              step={0.1}
              value={confPct}
              onChange={(e) => setConfPct(Number(e.target.value))}
              className="min-w-0 w-full flex-1 basis-48"
            />
            <output aria-live="polite" data-testid="conf-readout">{confPct.toFixed(1)}%</output>
          </label>
        </div>
        <div style={{ width: "100%", maxWidth: "100%", minWidth: 0, overflow: "hidden" }}>
        <DistributionChart
          hist={hist}
          kde={sim.terminal_kde}
          S0={S0}
          varPrice={vc.varPrice}
          cvarPrice={vc.cvarPrice}
          confidence={confPct / 100}
          onConfidenceChange={setConf}
        />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricCard label={`VaR ${confPct.toFixed(1)}% price`} value={fmtPrice(vc.varPrice)} help="Price at the (1 - confidence) quantile, from the histogram CDF (piecewise uniform within bins)." />
        <MetricCard label={`VaR ${confPct.toFixed(1)}% loss`} value={fmtPct(vc.varLoss)} help="(S0 - VaR price) / S0. Positive = loss, same convention as the API." />
        <MetricCard label={`CVaR ${confPct.toFixed(1)}% price`} value={fmtPrice(vc.cvarPrice)} help="Mean terminal price in the tail at or below VaR." />
        <MetricCard label={`CVaR ${confPct.toFixed(1)}% loss`} value={fmtPct(vc.cvarLoss)} />
      </div>
      <p className="text-xs" style={{ color: 'var(--text-dim)' }} data-testid="hist-note">
        Client-side, approx. from histogram (bin width {fmtPrice(binW)}).
      </p>

      <div className="glass p-3 text-sm" data-testid="api-reference">
        {apiRef ? (
          <>
            <strong>API reference (exact, from all paths):</strong> VaR{apiRef.tag} {fmtPct(apiRef.v)}, CVaR{apiRef.tag} {fmtPct(apiRef.c)}.{' '}
            <span data-testid="agree">
              {agree ? `The histogram figure agrees with the API within half a bin width (tolerance ±${fmtPrice(binW / 2)}).` : `The histogram figure differs from the API by more than half a bin width (tolerance ±${fmtPrice(binW / 2)}).`}
            </span>
          </>
        ) : (
          <>The API computes VaR/CVaR only at 95% and 99%. Choose one of those levels to compare against the exact value.</>
        )}
      </div>

      <div className="glass grid min-w-0 max-w-full gap-3 p-3" style={{ overflow: "hidden" }}>
        <h3 className="font-semibold">Target / stop probability calculator</h3>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="grid gap-1">
            <NumberField label="Target price" value={target} onChange={setTarget} min={0} step="any" hint={`S0 = ${fmtPrice(S0)}`} />
            <div data-testid="p-target">P(S_T ≥ target): <strong>{fmtPct(probs.pAbove, 1)}</strong> <span className="text-xs" style={{ color: 'var(--text-dim)' }}>approx. from histogram</span></div>
          </div>
          <div className="grid gap-1">
            <NumberField label="Stop price" value={stop} onChange={setStop} min={0} step="any" />
            <div data-testid="p-stop">P(S_T ≤ stop): <strong>{fmtPct(probs.pBelow, 1)}</strong> <span className="text-xs" style={{ color: 'var(--text-dim)' }}>approx. from histogram</span></div>
          </div>
        </div>
        {touchSet && (
          <div className="text-sm" data-testid="api-touch">
            <strong>Exact path-based probabilities from the run</strong> (touch at any step, so they are at least the terminal values above):
            {sim.request.target != null && <> target {fmtPrice(sim.request.target)}: P(touch) {fmtPct(sim.stats.p_touch_target, 1)}.</>}
            {sim.request.stop != null && <> stop {fmtPrice(sim.request.stop)}: P(touch) {fmtPct(sim.stats.p_touch_stop, 1)}.</>}
          </div>
        )}
      </div>

      <WarningList warnings={sim.warnings} />
    </section>
  )
}
