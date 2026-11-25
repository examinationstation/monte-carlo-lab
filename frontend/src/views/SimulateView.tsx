import { lazy, Suspense, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { motion } from 'framer-motion'
import { PathFan, fanXRange } from '../charts'
import { chart } from './chartLookup'
import { Segmented } from '../components'
import type { SimResult } from '../api/client'
import type { SimRun } from './useSimulate'

const CHART_H = 420

/** Lazy: the 3D cloud (and its density maths) is only fetched when the toggle is used, so the 2D view's cost is unchanged. */
const loadCloud = () => import('../charts/cloud/PathCloud')
const PathCloud = lazy(loadCloud)

const idle = (fn: () => void): (() => void) => {
  const w = window as unknown as { requestIdleCallback?: (cb: () => void) => number; cancelIdleCallback?: (h: number) => void }
  if (w.requestIdleCallback) {
    const h = w.requestIdleCallback(fn)
    return () => w.cancelIdleCallback?.(h)
  }
  const h = setTimeout(fn, 200)
  return () => clearTimeout(h)
}

type PathMode = '2d' | '3d'

export const fmtPct = (v: number | null | undefined): string =>
  v == null || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(1)}%`

const fade = { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.25 } }

function statCards(r: SimResult): { label: string; value: string }[] {
  const s = r.stats
  return [
    { label: 'Expected return', value: fmtPct(s.expected_return) },
    { label: 'P(up)', value: fmtPct(s.p_up) },
    { label: 'VaR 95', value: fmtPct(s.var95) },
    { label: 'CVaR 95', value: fmtPct(s.cvar95) },
    { label: 'VaR 99', value: fmtPct(s.var99) },
    { label: 'Median drawdown (p50)', value: fmtPct(s.max_drawdown_quantiles?.p50) },
    { label: 'P(touch target)', value: fmtPct(s.p_touch_target) },
    { label: 'P(touch stop)', value: fmtPct(s.p_touch_stop) },
  ]
}

const shimmer: CSSProperties = {
  background: 'linear-gradient(90deg, var(--panel) 25%, var(--panel-border) 50%, var(--panel) 75%)',
  backgroundSize: '200% 100%',
  animation: 'omega-shimmer 1.4s linear infinite',
  borderRadius: 10,
}

function Skeleton() {
  return (
    <div data-testid="sim-skeleton" aria-busy="true" aria-label="Running simulation" className="flex flex-col gap-3">
      <style>{'@keyframes omega-shimmer{from{background-position:200% 0}to{background-position:-200% 0}}'}</style>
      <div className="glass p-3">
        <div style={{ ...shimmer, height: CHART_H }} />
      </div>
      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="glass p-3">
            <div style={{ ...shimmer, height: 54 }} />
          </div>
        ))}
      </div>
    </div>
  )
}

function Warnings({ items }: { items: string[] }) {
  const [open, setOpen] = useState(false)
  if (items.length === 0) return null
  return (
    <div
      className="rounded-lg px-3 py-2 text-sm"
      style={{ border: '1px solid var(--c1)', color: 'var(--c1)' }}
      data-testid="warnings"
    >
      <button type="button" className="cursor-pointer font-semibold" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? '▾' : '▸'} {items.length} warning{items.length > 1 ? 's' : ''}
      </button>
      {open && (
        <ul className="mt-1 list-disc pl-5">
          {items.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

function ModelDetails({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <section className="glass px-4 py-2" data-testid="model-details">
      <button type="button" className="cursor-pointer text-sm font-semibold" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? '▾' : '▸'} Model details
      </button>
      {open && <div className="mt-3">{children}</div>}
    </section>
  )
}

function Result({ r }: { r: SimResult }) {
  // Memoised on run_id so the chart's draw-in animation plays once per run, not per re-render.
  const fan = useMemo(
    () => ({
      futureDates: r.future_dates,
      quantiles: r.quantiles,
      paths: r.display_paths,
      historyDates: r.history_dates ?? [],
      historyClose: r.history_close ?? [],
      target: r.request.target ?? null,
      stop: r.request.stop ?? null,
      isSample: r.data.is_sample,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [r.run_id],
  )
  const [mode, setMode] = useState<PathMode>('2d')
  // Once the 3D plot exists it stays mounted (hidden in 2D mode) so re-toggling skips the WebGL rebuild.
  const [cloudUsed, setCloudUsed] = useState(false)
  const pick = (m: PathMode) => {
    if (m === '3d') setCloudUsed(true)
    setMode(m)
  }
  // Prefetch the lazy chunk and the density once a result exists, so the first toggle is cheap.
  useEffect(() => {
    let live = true
    const cancel = idle(() => {
      void loadCloud().then((m) => live && m.prewarmCloud(r.display_paths)).catch(() => {})
    })
    return () => {
      live = false
      cancel()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.run_id])
  const warnings = [...new Set([...(r.data.warnings ?? []), ...(r.warnings ?? [])])]
  const VolFan = chart('VolFan')
  const RegimeChart = chart('RegimeChart')
  const AssetFans = chart('AssetFans')
  const CorrelationHeatmap = chart('CorrelationHeatmap')
  const DiagnosticsTable = chart('DiagnosticsTable')
  // Optional-panel props, memoised on run_id like the fan.
  const extra = useMemo(() => {
    const has = (o: Record<string, unknown> | null | undefined) => !!o && Object.keys(o).length > 0
    const reg = r.regimes as Record<string, unknown> | null | undefined
    const corr = r.correlation as Record<string, unknown> | null | undefined
    return {
      vol: has(r.variance_quantiles)
        ? {
            futureDates: r.future_dates,
            varianceQuantiles: r.variance_quantiles,
            // same x range as PathFan (history + forecast) so the stacked charts line up in time
            xRange: fanXRange(r.history_dates ?? [], r.future_dates),
          }
        : null,
      regime: has(reg)
        ? {
            historyDates: r.history_dates ?? [],
            historyClose: r.history_close ?? [],
            historyStates: reg!.history_states,
            labels: reg!.labels,
            futureDates: r.future_dates,
            regimeShare: reg!.regime_share,
            transitionMatrix: reg!.transition_matrix,
          }
        : null,
      assets:
        r.assets && r.assets.length > 0
          ? { assets: r.assets, portfolio: r.portfolio ?? undefined, futureDates: r.future_dates }
          : null,
      corr: has(corr) ? { names: corr!.names, input: corr!.input, simulated: corr!.simulated } : null,
      diag: { params: r.params, diagnostics: r.diagnostics ?? {}, periodsPerYear: r.data.periods_per_year },
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.run_id])
  return (
    <motion.div className="flex flex-col gap-3" {...fade}>
      {r.data.is_sample && (
        <div
          role="alert"
          data-testid="sample-banner"
          className="rounded-lg px-3 py-2 text-sm font-bold tracking-wider"
          style={{ background: 'var(--c1)', color: '#000' }}
        >
          SAMPLE DATA — synthetic series, not real market prices
        </div>
      )}
      <div className="glass p-3">
        <div className="mb-2 flex justify-end">
          <Segmented<PathMode>
            label="Path view"
            value={mode}
            onChange={pick}
            options={[
              { value: '2d', label: '2D fan' },
              { value: '3d', label: '3D cloud' },
            ]}
          />
        </div>
        {mode === '2d' && (
          <PathFan {...fan} animate title={`${r.data.symbol} — ${r.horizon_days}-day Monte Carlo fan`} height={CHART_H} />
        )}
        {cloudUsed && (
          <div data-testid="cloud-wrap" style={{ display: mode === '3d' ? 'block' : 'none' }}>
            <Suspense fallback={<div data-testid="cloud-loading" aria-busy="true" style={{ ...shimmer, height: CHART_H }} />}>
              <PathCloud
                futureDates={r.future_dates}
                paths={r.display_paths}
                isSample={r.data.is_sample}
                nSimulated={r.n_paths}
                title={`${r.data.symbol} — ${r.horizon_days}-day path density`}
                height={CHART_H}
              />
            </Suspense>
          </div>
        )}
      </div>
      {extra.vol && (
        <div className="glass p-3" data-testid="panel-volfan">
          <VolFan {...extra.vol} />
        </div>
      )}
      {extra.regime && (
        <div className="glass p-3" data-testid="panel-regime">
          <RegimeChart {...extra.regime} />
        </div>
      )}
      {extra.assets && (
        <div className="glass p-3" data-testid="panel-assets">
          <AssetFans {...extra.assets} />
        </div>
      )}
      {extra.corr && (
        <div className="glass p-3" data-testid="panel-correlation">
          <CorrelationHeatmap {...extra.corr} />
        </div>
      )}
      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
        {statCards(r).map((c) => (
          <div key={c.label} className="glass p-3" data-testid="stat-card">
            <div className="text-xs" style={{ color: 'var(--text-dim)' }}>{c.label}</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">{c.value}</div>
          </div>
        ))}
      </div>
      <p className="text-xs" style={{ color: 'var(--text-dim)' }} data-testid="meta-line">
        source {r.data.source} · {r.data.n_bars.toLocaleString('en-US')} bars · engine {r.engine} ·{' '}
        {r.n_paths.toLocaleString('en-US')} paths · {Math.round(r.runtime_ms)} ms · seed {r.seed}
      </p>
      <ModelDetails>
        <DiagnosticsTable {...extra.diag} />
      </ModelDetails>
      <Warnings items={warnings} />
    </motion.div>
  )
}

export function SimulateView({ sim }: { sim: SimRun }) {
  if (sim.status === 'pending') return <Skeleton />
  if (sim.status === 'error') {
    return (
      <motion.div
        role="alert"
        className="glass flex flex-col items-start gap-3 p-5"
        style={{ borderColor: 'var(--c6)' }}
        {...fade}
      >
        <p className="font-semibold" style={{ color: 'var(--c6)' }}>Simulation failed</p>
        <p className="text-sm">{sim.error?.message ?? 'Unknown error'}</p>
        <button
          type="button"
          onClick={sim.retry}
          className="cursor-pointer rounded-lg px-3 py-1 text-sm font-semibold"
          style={{ border: '1px solid var(--accent)', color: 'var(--accent)' }}
        >
          Retry
        </button>
      </motion.div>
    )
  }
  if (sim.status === 'success' && sim.data) return <Result r={sim.data} />
  return (
    <div className="glass px-10 py-12 text-center" data-testid="sim-empty">
      <p className="text-xl font-medium">Pick a symbol and press Run</p>
      <p className="mt-1 text-sm" style={{ color: 'var(--text-dim)' }}>
        Or press Ctrl+Enter. Results appear here.
      </p>
    </div>
  )
}
