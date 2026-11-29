import {
  Activity, ChevronDown, ChevronRight, Clock, Flag, Gauge, Layers, Mountain, OctagonX, ShieldAlert, TrendingDown, TrendingUp, TriangleAlert,
  Waypoints, Waves, Network, Link2, Grid3x3, Scale,
} from 'lucide-react'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { PathFan, fanXRange } from '../charts'
import { TerrainChart, buildTerrain } from '../charts/terrain'
import { chart } from './chartLookup'
import {
  Advanced, ChartCard, EmptyState, ErrorState, Icon, Plate, Section, Segmented, Skeleton, StatGrid, StatTile, useIsMobile, type ChartMode,
} from '../components'
import type { SimResult } from '../api/client'
import { MISSING, engineName, metricName, plainWords, sourceName } from '../lib/words'
import { friendlyError } from './simulate/friendlyError'
import { alignHistory, parseRegimes } from '../charts/regime/figures'
import { useSimStore } from '../state/simStore'
import type { SimRun } from './useSimulate'

const CHART_H = 440

/** Regimes panel history: states, dates and close prices cut to their common tail (same as the Regime view). */
export function regimeHistory(reg: Record<string, unknown>, dates: string[], close: number[]) {
  const info = parseRegimes(reg)
  if (!info) return { historyDates: dates, historyClose: close, historyStates: reg.history_states }
  const a = alignHistory(info, dates, close)
  return { historyDates: a.dates, historyClose: a.close, historyStates: a.states }
}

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

type ThreeStyle = 'cloud' | 'terrain'

export const fmtPct = (v: number | null | undefined): string =>
  v == null || !Number.isFinite(v) ? MISSING : `${(v * 100).toFixed(1)}%`

const fade = { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.2 } }

type Tone = 'neutral' | 'accent' | 'up' | 'down' | 'warn' | 'info'

function statTiles(r: SimResult) {
  const s = r.stats
  const sign = (v: number | null | undefined): Tone => (v == null || !Number.isFinite(v) || v === 0 ? 'neutral' : v > 0 ? 'up' : 'down')
  return [
    {
      label: 'Expected return', value: s.expected_return, icon: Activity, tone: sign(s.expected_return),
      help: 'The average return over the whole horizon, taken across all simulated paths. Single paths can end far above or below it.',
    },
    {
      label: 'Chance of a gain', value: s.p_up, icon: TrendingUp, tone: 'accent' as Tone,
      help: 'The chance of finishing higher than today: the share of simulated paths that end above the starting price.',
    },
    {
      label: metricName('var95'), value: s.var95, icon: ShieldAlert, tone: 'down' as Tone,
      help: 'Value at Risk: a loss that only 5 in 100 paths do worse than. In the other 95 paths the loss is smaller than this figure.',
    },
    {
      label: metricName('cvar95'), value: s.cvar95, icon: TrendingDown, tone: 'down' as Tone,
      help: 'Expected Shortfall: the average loss in the worst 5% of paths. It says how bad the bad cases are, not just where they start.',
    },
    {
      label: metricName('var99'), value: s.var99, icon: ShieldAlert, tone: 'down' as Tone,
      help: 'Like Value at Risk at 95 percent but stricter: a loss that only 1 in 100 paths do worse than.',
    },
    {
      label: 'Median drawdown', value: s.max_drawdown_quantiles?.p50, icon: Scale, tone: 'warn' as Tone,
      help: 'Maximum drawdown is the biggest fall from a peak to a later low along one path. This is the middle value: half the paths fall less, half fall more.',
    },
    {
      label: 'Chance of touching the target', value: s.p_touch_target, icon: Flag, tone: 'up' as Tone,
      help: 'The chance that a path reaches your target price at any point before the horizon ends, not only at the end. Empty when no target was set.',
    },
    {
      label: 'Chance of touching the stop', value: s.p_touch_stop, icon: OctagonX, tone: 'down' as Tone,
      help: 'The chance that a path falls to your stop price at any point before the horizon ends. Empty when no stop was set.',
    },
  ]
}

function SimSkeleton() {
  return (
    <div data-testid="sim-skeleton" aria-busy="true" aria-label="Running simulation" className="grid gap-3">
      <StatGrid>
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="glass lozenge p-4">
            <Skeleton lines={2} height={20} label="Loading metric" />
          </div>
        ))}
      </StatGrid>
      <Plate as="div" reveal={false} bodyClassName="!p-4">
        <Skeleton lines={1} height={CHART_H} label="Loading chart" />
      </Plate>
    </div>
  )
}

function Warnings({ items }: { items: string[] }) {
  const [open, setOpen] = useState(false)
  if (items.length === 0) return null
  return (
    <Plate as="div" tone="warn" testId="warnings" ariaLabel="Warnings" reveal={false} bodyClassName="!px-4 !py-3 text-sm">
      <button type="button" className="flex cursor-pointer items-center gap-2 font-semibold text-warn" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon icon={TriangleAlert} size={16} />
        {items.length} warning{items.length > 1 ? 's' : ''}
        <Icon icon={open ? ChevronDown : ChevronRight} size={14} />
      </button>
      {open && (
        <ul className="mt-2 list-disc pl-6 text-muted">
          {items.map((w, i) => (
            <li key={i}>{plainWords(w)}</li>
          ))}
        </ul>
      )}
    </Plate>
  )
}

const price = (v: number | undefined) => (v == null || !Number.isFinite(v) ? MISSING : v.toLocaleString('en-US', { maximumFractionDigits: 2 }))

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
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [r.run_id],
  )
  const mobile = useIsMobile()
  const [mode, setMode] = useState<ChartMode>('2d')
  const [style, setStyle] = useState<ThreeStyle>('cloud')
  // Once a 3D plot exists it stays mounted (hidden when not shown) so re-toggling skips the WebGL rebuild.
  const [cloudUsed, setCloudUsed] = useState(false)
  const [terrainUsed, setTerrainUsed] = useState(false)
  const cloudRef = useRef<HTMLDivElement | null>(null)
  const terrainRef = useRef<HTMLDivElement | null>(null)
  const pick = (m: ChartMode, st: ThreeStyle = style) => {
    if (m === '3d') {
      if (st === 'cloud') setCloudUsed(true)
      else setTerrainUsed(true)
    }
    setMode(m)
  }
  const pickStyle = (st: ThreeStyle) => {
    setStyle(st)
    pick('3d', st)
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
  // The probability terrain (per-day density of the display paths) is computed the first time it is shown.
  const terrain = useMemo(() => (terrainUsed ? buildTerrain(r.display_paths, { startStep: 'auto' }) : null), [terrainUsed, r.run_id]) // eslint-disable-line react-hooks/exhaustive-deps
  const warnings = [...new Set([...(r.data.warnings ?? []), ...(r.warnings ?? [])])]
  const VolFan = chart('VolFan')
  const RegimeChart = chart('RegimeChart')
  const AssetFans = chart('AssetFans')
  const CorrelationHeatmap = chart('CorrelationHeatmap')
  const DiagnosticsTable = chart('DiagnosticsTable')
  // Optional panel props, memoised on run_id like the fan.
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
            // The API sends every fitted state but at most 500 prices: align all three on their common tail.
            ...regimeHistory(reg!, r.history_dates ?? [], r.history_close ?? []),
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
      diag: { params: r.params, diagnostics: r.diagnostics ?? {}, periodsPerYear: r.data.periods_per_year, isSample: r.data.is_sample, symbol: r.data.symbol, runLabel: `${engineName(r.engine)}, ${r.n_paths.toLocaleString('en-US')} paths` },
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.run_id])

  const last = r.future_dates.length - 1
  const p50 = r.quantiles?.p50?.[last]
  const p05 = r.quantiles?.p05?.[last]
  const p95 = r.quantiles?.p95?.[last]
  const summary =
    p50 != null && p05 != null && p95 != null
      ? `${r.data.symbol} fan over ${r.horizon_days} days from ${r.n_paths.toLocaleString('en-US')} simulated paths. Median end price ${price(p50)}; 90% of paths end between ${price(p05)} and ${price(p95)}.`
      : undefined
  const sub = `${r.data.symbol} · ${r.horizon_days} day horizon · ${r.n_paths.toLocaleString('en-US')} simulated paths`
  const origin = { symbol: r.data.symbol, runLabel: `${engineName(r.engine)}, ${r.n_paths.toLocaleString('en-US')} paths, ${r.horizon_days} days` }
  const cameraRef = style === 'cloud' ? cloudRef : terrainRef
  const showStyle = mode === '3d'

  return (
    <motion.div className="grid min-w-0 gap-4" {...fade}>
      {r.data.is_sample && (
        <div role="alert" data-testid="sample-banner" className="glass lozenge flex items-center gap-3 p-3 text-sm font-semibold text-warn">
          <Icon icon={TriangleAlert} size={18} />
          SAMPLE DATA: synthetic series, not real market prices
        </div>
      )}
      <Section id="sim-key" title="Key numbers" icon={Gauge} reveal={false}>
      <StatGrid min={mobile ? 140 : 230}>
        {statTiles(r).map((c) => (
          <StatTile key={c.label} testId="stat-card" label={c.label} value={c.value} format={fmtPct} icon={c.icon} tone={c.tone} help={c.help} countUp />
        ))}
      </StatGrid>
      </Section>

      <Section id="sim-fan" title="Price paths" icon={Waypoints} reveal={false}>
      <ChartCard
        title="Path fan"
        subtitle={sub}
        icon={Waypoints}
        info="Each faint line is one simulated price path. The shaded bands show where 50% and 90% of the paths fall and the bright line is the median. Switch to 3D to see where the paths bunch up. In 3D, drag to rotate and scroll to zoom."
        summary={summary}
        galleryOrigin={origin}
        mode={mode}
        onModeChange={(m) => pick(m)}
        modeLabels={{ '2d': '2D fan', '3d': '3D' }}
        cameraRef={cameraRef}
        cameraPresets
        isSample={r.data.is_sample}
        height={CHART_H}
        testId="panel-fan"
        toolbar={
          showStyle ? (
            <Segmented<ThreeStyle>
              size="sm"
              label="3D style"
              value={style}
              onChange={pickStyle}
              options={[
                { value: 'cloud', label: 'Path cloud', icon: Layers },
                { value: 'terrain', label: 'Terrain', icon: Mountain },
              ]}
            />
          ) : undefined
        }
        footer={
          mode === '3d'
            ? style === 'cloud'
              ? 'Path cloud: how crowded each price level is. Drag to rotate.'
              : `Terrain: height is price density per day, from ${r.display_paths.length.toLocaleString('en-US')} display paths.`
            : undefined
        }
      >
        {({ height }) => (
          <>
            {mode === '2d' && <PathFan {...fan} animate height={height} />}
            {cloudUsed && (
              <div data-testid="cloud-wrap" style={{ display: mode === '3d' && style === 'cloud' ? 'block' : 'none' }}>
                <Suspense fallback={<Skeleton lines={1} height={height} label="Loading 3D cloud" />}>
                  <PathCloud futureDates={r.future_dates} paths={r.display_paths} nSimulated={r.n_paths} height={height} cameraRef={cloudRef} />
                </Suspense>
              </div>
            )}
            {terrainUsed && (
              <div data-testid="terrain-wrap" style={{ display: mode === '3d' && style === 'terrain' ? 'block' : 'none' }}>
                <TerrainChart terrain={terrain} height={height} cameraRef={terrainRef} priceTitle="Price" />
              </div>
            )}
          </>
        )}
      </ChartCard>
      </Section>

      {(extra.vol || extra.regime || extra.assets || extra.corr) && (
      <Section id="sim-panels" title="Volatility, regimes and assets" icon={Waves} reveal={false} className="grid min-w-0 gap-4">
      {extra.vol && (
        <ChartCard testId="panel-volfan" title="Volatility fan" icon={Waves} fullscreenable={false} isSample={r.data.is_sample} galleryOrigin={origin}
          info="How volatile the model expects the asset to be over time. A rising band means the model sees stormier days ahead.">
          <VolFan {...extra.vol} />
        </ChartCard>
      )}
      {extra.regime && (
        <ChartCard testId="panel-regime" title="Regimes" icon={Network} fullscreenable={false} isSample={r.data.is_sample} galleryOrigin={origin}
          info="The hidden market states the model found (for example calm and stormy), the history coloured by state, and how likely it is to switch.">
          <RegimeChart {...extra.regime} />
        </ChartCard>
      )}
      {extra.assets && (
        <ChartCard testId="panel-assets" title="Asset fans" icon={Link2} fullscreenable={false} isSample={r.data.is_sample} galleryOrigin={origin}
          info="One fan per asset plus the weighted portfolio, simulated together so their moves stay linked.">
          <AssetFans {...extra.assets} />
        </ChartCard>
      )}
      {extra.corr && (
        <ChartCard testId="panel-correlation" title="Correlation" icon={Grid3x3} fullscreenable={false} isSample={r.data.is_sample} galleryOrigin={origin}
          info="Left: how the assets moved together in history. Right: how they move together in the simulation. They should look alike.">
          <CorrelationHeatmap {...extra.corr} />
        </ChartCard>
      )}

      </Section>
      )}

      <Section id="sim-details" title="Run details" icon={Clock} reveal={false} className="grid min-w-0 gap-4">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted" data-testid="meta-line">
        <Icon icon={Clock} size={13} />
        <span>
          Source {sourceName(r.data.source)} · {r.data.n_bars.toLocaleString('en-US')} bars · engine {engineName(r.engine)} ·{' '}
          {r.n_paths.toLocaleString('en-US')} paths · {Math.round(r.runtime_ms)} milliseconds · seed {r.seed}
        </span>
      </p>
      <div data-testid="model-details">
        <Advanced title="Model details" hint="Fitted parameters" persistKey="sim-model-details">
          <div className="min-w-0 overflow-x-auto">
            <DiagnosticsTable {...extra.diag} />
          </div>
        </Advanced>
      </div>
      <Warnings items={warnings} />
      </Section>
    </motion.div>
  )
}

const QUICK_STARTS = [
  { label: 'Try SPY over one year', symbol: 'SPY', horizon: 252 },
  { label: 'Try BTC/USD over 90 days', symbol: 'BTC/USD', horizon: 90 },
]

export function SimulateView({ sim }: { sim: SimRun }) {
  if (sim.status === 'pending') return <SimSkeleton />
  if (sim.status === 'error') {
    return (
      <motion.div {...fade}>
        <ErrorState title="Simulation failed" detail={friendlyError(sim.error?.message)} onRetry={sim.retry} />
      </motion.div>
    )
  }
  if (sim.status === 'success' && sim.data) return <Result r={sim.data} />
  return (
    <EmptyState
      testId="sim-empty"
      icon={Waypoints}
      title="Pick a symbol and press Run"
      hint="Or press Ctrl and Enter together."
      actions={QUICK_STARTS.map((q) => ({
        label: q.label,
        onClick: () => {
          const st = useSimStore.getState()
          st.setSymbol(q.symbol)
          st.setHorizon(q.horizon)
          sim.run()
        },
      }))}
    />
  )
}
