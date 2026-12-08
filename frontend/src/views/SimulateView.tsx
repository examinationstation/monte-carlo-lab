import { ChevronDown, Grid3x3, Link2, Network, TriangleAlert, Waves } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { SimChart } from '../charts/sim'
import { fanXRange } from '../charts'
import { chart } from './chartLookup'
import { ChartCard, EmptyState, ErrorState, Icon, Notice, Segmented, Skeleton, StatCard, StatGrid, useIsMobile, useMediaQuery } from '../components'
import type { SimResult } from '../api/client'
import { fmtInt, fmtPct, fmtPrice, fmtProb } from '../lib/format'
import { engineName, metricName, plainWords, sourceName } from '../lib/words'
import { friendlyError } from './simulate/friendlyError'
import { OutcomePanel, PercentileTable } from './simulate/OutcomePanel'
import { alignHistory, parseRegimes } from '../charts/regime/figures'
import { useSimStore, type ViewMode } from '../state/simStore'
import type { SimRun } from './useSimulate'

/** Regimes panel history: states, dates and close prices cut to their common tail (same as the Regime view). */
export function regimeHistory(reg: Record<string, unknown>, dates: string[], close: number[]) {
  const info = parseRegimes(reg)
  if (!info) return { historyDates: dates, historyClose: close, historyStates: reg.history_states }
  const a = alignHistory(info, dates, close)
  return { historyDates: a.dates, historyClose: a.close, historyStates: a.states }
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function SimSkeleton() {
  return (
    <div data-testid="sim-skeleton" aria-busy="true" aria-label="Running simulation" className="grid min-w-0 gap-4">
      <div className="card" style={{ height: 440 }}>
        <Skeleton lines={1} height={400} label="Loading chart" />
      </div>
      <StatGrid>
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="card">
            <Skeleton lines={2} height={20} label="Loading metric" />
          </div>
        ))}
      </StatGrid>
    </div>
  )
}

function Warnings({ items }: { items: string[] }) {
  const [open, setOpen] = useState(false)
  if (items.length === 0) return null
  return (
    <div data-testid="warnings" aria-label="Warnings" role="group">
      <Notice tone="warning" icon={TriangleAlert}>
        <button type="button" className="flex cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-sm font-medium text-ink" aria-expanded={open} onClick={() => setOpen(!open)}>
          {items.length} warning{items.length > 1 ? 's' : ''}
          <Icon icon={ChevronDown} size={16} className={open ? 'rotate-180' : ''} />
        </button>
        {open && (
          <ul className="mt-2 list-disc pl-6 text-ink-2">
            {items.map((w, i) => (
              <li key={i}>{plainWords(w)}</li>
            ))}
          </ul>
        )}
      </Notice>
    </div>
  )
}

/** A disclosure whose content is only mounted while it is open (the panels inside draw Plotly charts). */
function Details({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div data-testid="sim-details" className="min-w-0 rounded-lg border border-line bg-surface">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-lg border-0 bg-transparent px-4 text-left text-sm font-medium text-ink hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <Icon icon={ChevronDown} size={16} className={`shrink-0 text-muted ${open ? 'rotate-180' : ''}`} />
        {title}
      </button>
      {open && <div className="grid min-w-0 gap-4 border-0 border-t border-solid border-line p-4">{children}</div>}
    </div>
  )
}

function Result({ r, stale }: { r: SimResult; stale: boolean }) {
  const mobile = useIsMobile()
  const tablet = useMediaQuery('(max-width: 1023px)')
  const viewMode = useSimStore((s) => s.viewMode)
  const setViewMode = useSimStore((s) => s.setViewMode)
  const chartH = mobile ? 280 : tablet ? 320 : 420
  // Memoised on run_id so the chart's draw in plays once per run, not per re-render.
  const fan = useMemo(
    () => ({
      futureDates: r.future_dates,
      quantiles: r.quantiles,
      paths: r.display_paths,
      S0: r.S0,
      historyDates: r.history_dates ?? [],
      historyClose: r.history_close ?? [],
      target: r.request.target ?? null,
      stop: r.request.stop ?? null,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [r.run_id],
  )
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
        ? { futureDates: r.future_dates, varianceQuantiles: r.variance_quantiles, xRange: fanXRange(r.history_dates ?? [], r.future_dates) }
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
      assets: r.assets && r.assets.length > 0 ? { assets: r.assets, portfolio: r.portfolio ?? undefined, futureDates: r.future_dates } : null,
      corr: has(corr) ? { names: corr!.names, input: corr!.input, simulated: corr!.simulated } : null,
      diag: { params: r.params, diagnostics: r.diagnostics ?? {}, periodsPerYear: r.data.periods_per_year, isSample: r.data.is_sample, symbol: r.data.symbol, runLabel: `${engineName(r.engine)}, ${fmtInt(r.n_paths)} paths` },
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.run_id])

  const last = r.future_dates.length - 1
  const s = r.stats
  const p50 = r.quantiles?.p50?.[last]
  const p05 = r.quantiles?.p05?.[last]
  const p95 = r.quantiles?.p95?.[last]
  const S0 = finite(r.S0) ? r.S0 : null
  const medianEnd = finite(p50) ? p50 : finite(s.median_terminal) ? s.median_terminal : null
  const medianChange = medianEnd != null && S0 != null && S0 > 0 ? medianEnd / S0 - 1 : null
  const summary =
    finite(p50) && finite(p05) && finite(p95)
      ? `${r.data.symbol} fan over ${fmtInt(r.horizon_days)} days from ${fmtInt(r.n_paths)} simulated paths. Median end price ${fmtPrice(p50)}; 90% of paths end between ${fmtPrice(p05)} and ${fmtPrice(p95)}.`
      : undefined
  const sub = `${r.data.symbol} · ${fmtInt(r.horizon_days)} days · ${fmtInt(r.n_paths)} paths`
  const origin = { symbol: r.data.symbol, runLabel: `${engineName(r.engine)}, ${fmtInt(r.n_paths)} paths, ${fmtInt(r.horizon_days)} days` }
  const hasStop = s.p_touch_stop != null

  return (
    <div className="grid min-w-0 gap-4" data-stale={stale || undefined} aria-busy={stale || undefined}>
      {r.data.is_sample && (
        <Notice tone="warning" role="alert" testId="sample-banner" icon={TriangleAlert}>
          <span className="font-medium text-ink">SAMPLE DATA: synthetic series, not real market prices</span>
        </Notice>
      )}
      <p className="sr-only" aria-live="polite" data-testid="run-summary" key={r.run_id}>
        {`Simulation finished. Median end price ${fmtPrice(medianEnd)}. Chance of a gain ${fmtProb(s.p_up)}.`}
      </p>

      <ChartCard
        title="Path fan"
        subtitle={sub}
        info="The bands hold 50% and 90% of the simulated paths; the solid line is the median. Switch to Paths to see individual paths. Hover or press the arrow keys to read values day by day."
        summary={summary}
        galleryOrigin={origin}
        isSample={r.data.is_sample}
        height={chartH}
        testId="panel-fan"
        toolbar={
          <div data-testid="view-toggle">
            <Segmented<ViewMode>
              size="sm"
              label="Chart view"
              value={viewMode}
              onChange={setViewMode}
              options={[
                { value: 'fan', label: 'Fan' },
                { value: 'paths', label: 'Paths' },
              ]}
            />
          </div>
        }
        footer={
          <span data-testid="meta-line">
            Source {sourceName(r.data.source)} · {fmtInt(r.data.n_bars)} bars · engine {engineName(r.engine)} · {fmtInt(r.n_paths)} paths · {fmtInt(Math.round(r.runtime_ms))} milliseconds · seed {r.seed}
          </span>
        }
      >
        {({ height }) => <SimChart {...fan} runId={r.run_id} mode={viewMode === "hist" ? "fan" : viewMode} height={height} stale={stale} />}
      </ChartCard>

      <StatGrid>
        <StatCard
          testId="stat-card"
          label="Median end price"
          value={medianEnd}
          format={(n) => fmtPrice(n)}
          delta={medianChange}
          deltaFormat={(n) => fmtPct(n)}
          hint="Change from the start price"
          help="The middle outcome: half of the simulated paths end above this price and half below it."
        />
        <StatCard
          testId="stat-card"
          label="Chance of a gain"
          value={s.p_up}
          format={(n) => fmtProb(n)}
          help="The chance of finishing higher than today: the share of simulated paths that end above the starting price."
        />
        <StatCard
          testId="stat-card"
          label={metricName('var95')}
          value={s.var95}
          format={(n) => fmtPct(n)}
          tone="loss"
          help="Value at Risk: a loss that only 5 in 100 paths do worse than. In the other 95 paths the loss is smaller than this figure."
        />
        {hasStop ? (
          <StatCard
            testId="stat-card"
            label="Chance of touching the stop"
            value={s.p_touch_stop}
            format={(n) => fmtProb(n)}
            tone="warning"
            help="The chance that a path falls to your stop price at any point before the horizon ends, not only at the end."
          />
        ) : (
          <StatCard
            testId="stat-card"
            label="Median drawdown"
            value={s.max_drawdown_quantiles?.p50}
            format={(n) => fmtPct(n)}
            tone="loss"
            help="Maximum drawdown is the biggest fall from a peak to a later low along one path. This is the middle value: half the paths fall less, half fall more."
          />
        )}
      </StatGrid>

      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <OutcomePanel r={r} height={mobile ? 220 : 280} />
        <PercentileTable r={r} />
      </div>

      <Warnings items={warnings} />

      <Details title="Details">
        <div data-testid="model-details" className="min-w-0 overflow-x-auto">
          <DiagnosticsTable {...extra.diag} />
        </div>
        {extra.vol && (
          <ChartCard testId="panel-volfan" title="Volatility fan" icon={Waves} fullscreenable={false} isSample={r.data.is_sample} galleryOrigin={origin}
            info="How volatile the model expects the asset to be over time. A rising band means stormier days ahead.">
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
      </Details>
    </div>
  )
}

const QUICK_STARTS = [{ label: 'Try SPY', symbol: 'SPY', horizon: 252 }]

/**
 * The result column. `last` is the previous result: while a new run is in flight it stays visible at 60 percent with a
 * thin progress line on top (never a blank plot); only the very first run shows a skeleton.
 */
export function SimulateView({ sim, last }: { sim: SimRun; last?: SimResult }) {
  const shown = sim.data ?? last
  if (sim.status === 'pending' && !shown) return <SimSkeleton />
  if (sim.status === 'error') {
    return <ErrorState title="Simulation failed" detail={friendlyError(sim.error?.message)} onRetry={sim.retry} />
  }
  if (shown) {
    const pending = sim.status === 'pending'
    return (
      <div className="min-w-0">
        {pending && <div aria-hidden="true" data-testid="stale-progress" className="mb-2 h-0.5 w-full animate-pulse rounded-sm bg-accent" />}
        <Result r={shown} stale={pending} />
      </div>
    )
  }
  return (
    <EmptyState
      testId="sim-empty"
      icon={Grid3x3}
      title="Pick a symbol and run"
      hint="Or press Ctrl and Enter together."
      actions={QUICK_STARTS.map((q) => ({
        label: q.label,
        variant: 'secondary' as const,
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
