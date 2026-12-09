import { ChevronDown, Grid3x3, Link2, Network, TriangleAlert, Waves } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { OutcomeHistogram, SimChart, asHist, pathsEndingIn, percentilePrice, rangeFromBin, rangeShare } from '../charts/sim'
import { fanXRange } from '../charts'
import { chart } from './chartLookup'
import { Button, ChartCard, EmptyState, ErrorState, Icon, MOTION, Notice, Segmented, SkeletonFan, SkeletonStat, StatCard, StatGrid, useIsMobile, useMediaQuery, useMotionPrefs } from '../components'
import type { SimResult } from '../api/client'
import { fmtInt, fmtPct, fmtPrice, fmtProb } from '../lib/format'
import { compareOverlay, useScenarioStore } from '../state/scenarios'
import { engineName, metricName, plainWords, sourceName } from '../lib/words'
import { friendlyError } from './simulate/friendlyError'
import { CompactOutcome, OutcomePanel, PercentileTable } from './simulate/OutcomePanel'
import { fitWindowText, outOfHundred, verdictText } from './simulate/verdict'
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

const VolFan = chart('VolFan')
const RegimeChart = chart('RegimeChart')
const AssetFans = chart('AssetFans')
const CorrelationHeatmap = chart('CorrelationHeatmap')
const DiagnosticsTable = chart('DiagnosticsTable')

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** First run: a fan silhouette and four figure blocks, named by the real number of paths of the request. */
function SimSkeleton() {
  const nPaths = useSimStore((s) => s.n_paths)
  const mobile = useIsMobile()
  return (
    <div data-testid="sim-skeleton" aria-busy="true" aria-label="Running simulation" className="grid min-w-0 gap-4">
      <div className="card grid min-w-0 gap-3">
        <p className="text-sm font-medium text-ink-2" data-testid="sim-skeleton-label">
          Simulating {fmtInt(nPaths)} paths
        </p>
        <SkeletonFan height={mobile ? 320 : 400} />
      </div>
      <SkeletonStat count={4} />
    </div>
  )
}

/** The verdict line. On the first result it fades in last of the run choreography (after the draw in and the count up have begun). */
function Verdict({ text }: { text: string }) {
  const { enabled } = useMotionPrefs()
  const [shown, setShown] = useState(!enabled)
  useEffect(() => {
    if (!enabled) return
    const id = window.setTimeout(() => setShown(true), MOTION.draw)
    return () => window.clearTimeout(id)
  }, [enabled])
  return (
    <p
      data-testid="verdict"
      aria-live="polite"
      className="max-w-[70ch] text-lg font-light leading-snug tracking-tight text-ink"
      style={{ opacity: shown || !enabled ? 1 : 0, transition: 'opacity var(--dur-base) var(--ease-out)' }}
    >
      {text}
    </p>
  )
}

/**
 * "12 of 300 shown paths end between $700 and $725 (4.1% of all paths)" with a Clear selection chip. The line has a fixed
 * height whether or not a bar is chosen, so choosing one never moves the page. Polite live region; empty while no bar is chosen.
 */
function SelectionStatus({ r }: { r: SimResult }) {
  const sel = useSimStore((s) => s.selectedRange)
  const setSelectedRange = useSimStore((s) => s.setSelectedRange)
  const hist = asHist(r.terminal_hist)
  const shown = r.display_paths ?? []
  const active = !!sel && !!hist
  const n = active ? pathsEndingIn(shown, sel).length : 0
  const dp = active && sel.hi - sel.lo >= 5 ? 0 : 2
  return (
    <div className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1">
      {active && (
        <>
          <p data-testid="selection-status" aria-live="polite" role="status" className="num min-w-0 text-sm text-ink-2">
            {fmtInt(n)} of {fmtInt(shown.length)} shown paths end between {fmtPrice(sel.lo, { dp })} and {fmtPrice(sel.hi, { dp })} ({fmtPct(rangeShare(hist, sel))} of all paths)
          </p>
          <Button size="sm" variant="secondary" onClick={() => setSelectedRange(null)}>
            Clear selection
          </Button>
        </>
      )}
    </div>
  )
}

/** The histogram as the main chart (the Histogram view of the toggle). A click on a bar chooses its price range. */
function MainHistogram({ r, height }: { r: SimResult; height: number }) {
  const percentile = useSimStore((s) => s.percentile)
  const outcomeTarget = useSimStore((s) => s.outcomeTarget)
  const selectedRange = useSimStore((s) => s.selectedRange)
  const setSelectedRange = useSimStore((s) => s.setSelectedRange)
  const hist = asHist(r.terminal_hist)
  const reqTarget = finite(r.request?.target) ? r.request.target : null
  return (
    <OutcomeHistogram
      hist={hist}
      S0={finite(r.S0) ? r.S0 : null}
      target={outcomeTarget ?? reqTarget}
      percentile={percentile}
      percentileValue={percentilePrice(r.quantiles, hist, percentile)}
      height={height}
      variant="main"
      showClear={false}
      testId="outcome-histogram-main"
      selectedBin={selectedRange?.bin ?? null}
      onSelectBin={(bin) => setSelectedRange(bin == null || !hist ? null : rangeFromBin(hist, bin))}
    />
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
  const xl = useMediaQuery('(min-width: 1280px)')
  const coarse = useMediaQuery('(pointer: coarse)')
  const viewMode = useSimStore((s) => s.viewMode)
  const setViewMode = useSimStore((s) => s.setViewMode)
  const selectedRange = useSimStore((s) => s.selectedRange)
  const setSelectedRange = useSimStore((s) => s.setSelectedRange)
  const compareOn = useSimStore((s) => s.compareOn)
  const scenarios = useScenarioStore((s) => s.items)
  const compareId = useScenarioStore((s) => s.compareId)
  const chartH = mobile ? 320 : tablet ? 320 : 420
  // A new run clears the chosen price range (its bins belong to the old histogram); so does Escape.
  // Before paint, so the old range never shows for one frame on the new run's paths.
  useLayoutEffect(() => {
    setSelectedRange(null)
  }, [r.run_id, setSelectedRange])
  const hasSelection = selectedRange != null
  useEffect(() => {
    if (!hasSelection) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role="dialog"][aria-modal="true"]')) return
      setSelectedRange(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [hasSelection, setSelectedRange])
  const overlay = useMemo(() => {
    const sc = compareOn ? scenarios.find((i) => i.id === compareId) : undefined
    return sc ? compareOverlay(sc, { S0: r.S0, symbol: r.data.symbol }) : null
  }, [compareOn, scenarios, compareId, r.S0, r.data.symbol])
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
  const lossAmount = finite(s.var95) && S0 != null ? fmtPrice(Math.abs(s.var95) * S0) : null
  const ddWorst = s.max_drawdown_quantiles?.p95

  return (
    <div
      className="grid min-w-0 gap-4"
      data-stale={stale || undefined}
      aria-busy={stale || undefined}
      style={{ opacity: stale ? 0.6 : 1, transition: 'opacity var(--dur-fast) var(--ease-out)' }}
    >
      {r.data.is_sample && (
        <Notice tone="warning" role="alert" testId="sample-banner" icon={TriangleAlert}>
          <span className="font-medium text-ink">SAMPLE DATA: synthetic series, not real market prices</span>
        </Notice>
      )}
      <p className="sr-only" aria-live="polite" data-testid="run-summary" key={r.run_id}>
        {`Simulation finished. Median end price ${fmtPrice(medianEnd)}. Chance of a gain ${fmtProb(s.p_up)}.`}
      </p>

      {/* Not keyed by run: the fade plays on the first result only, and later runs (a live drag) update the text in place. */}
      <Verdict text={verdictText(r)} />

      <div className={`grid min-w-0 gap-4 ${xl && viewMode !== 'hist' ? 'xl:grid-cols-[minmax(0,1fr)_300px]' : ''}`}>
        <ChartCard
          title="Path fan"
          subtitle={sub}
          subtitleExtra={fitWindowText(r)}
          info="The bands hold 50% and 90% of the simulated paths; the solid line is the median. Switch to Paths to see individual paths, or to Histogram for the share of paths by end price. Hover or press the arrow keys to read values day by day."
          summary={summary}
          galleryOrigin={origin}
          isSample={r.data.is_sample}
          height={chartH}
          bleed={mobile}
          bodyKey={viewMode === 'hist' ? 'hist' : 'chart'}
          hint={
            viewMode === 'hist' || mobile ? undefined : (
              <span data-testid="chart-hint" className="max-[399px]:hidden">
                {coarse ? 'Tap for values' : 'Hover for values, drag to zoom, double click to reset'}
              </span>
            )
          }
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
                  { value: 'hist', label: 'Histogram' },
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
          {({ height }) =>
            viewMode === 'hist' ? (
              <MainHistogram r={r} height={height} />
            ) : (
              <SimChart {...fan} runId={r.run_id} mode={viewMode} height={height} stale={stale} compare={overlay} selectedRange={selectedRange} compact={mobile} />
            )
          }
        </ChartCard>
        {xl && viewMode !== 'hist' && <CompactOutcome r={r} height={260} showClear={false} />}
      </div>

      <SelectionStatus r={r} />

      <StatGrid>
        <StatCard
          testId="stat-card"
          size="lg"
          delayMs={MOTION.slow}
          label="Median end price"
          value={medianEnd}
          format={(n) => fmtPrice(n)}
          delta={medianChange}
          deltaFormat={(n) => fmtPct(n)}
          deltaChip
          hint="Change from the start price"
          meaning="Half of the simulated paths end above this price and half below."
          help="The middle outcome: half of the simulated paths end above this price and half below it."
        />
        <StatCard
          testId="stat-card"
          size="lg"
          delayMs={MOTION.slow}
          label="Chance of a gain"
          value={s.p_up}
          format={(n) => fmtProb(n)}
          meaning={finite(s.p_up) ? `${outOfHundred(s.p_up).lead.replace(/^In /, '')} simulated paths end above the start price.` : undefined}
          help="The chance of finishing higher than today: the share of simulated paths that end above the starting price."
        />
        <StatCard
          testId="stat-card"
          size="lg"
          delayMs={MOTION.slow}
          label={metricName('var95')}
          value={s.var95}
          format={(n) => fmtPct(n)}
          tone="loss"
          meaning="The size of the loss at the 5th percentile of outcomes."
          context={`In 5 of 100 paths the loss is worse than this${lossAmount && S0 != null ? `; ${lossAmount} on a ${fmtPrice(S0)} start` : ''}`}
          help="Value at Risk: a loss that only 5 in 100 paths do worse than. In the other 95 paths the loss is smaller than this figure."
        />
        {hasStop ? (
          <StatCard
            testId="stat-card"
            size="lg"
            delayMs={MOTION.slow}
            label="Chance of touching the stop"
            value={s.p_touch_stop}
            format={(n) => fmtProb(n)}
            tone="warning"
            meaning="Share of paths that fall to your stop price at any time before the end."
            help="The chance that a path falls to your stop price at any point before the horizon ends, not only at the end."
          />
        ) : (
          <StatCard
            testId="stat-card"
            size="lg"
            delayMs={MOTION.slow}
            label="Median drawdown"
            value={s.max_drawdown_quantiles?.p50}
            format={(n) => fmtPct(n)}
            tone="loss"
            meaning="The usual biggest fall from a peak to a later low along one path."
            context={finite(ddWorst) ? `In 5 of 100 paths the fall is worse than ${fmtPct(ddWorst)}` : undefined}
            help="Maximum drawdown is the biggest fall from a peak to a later low along one path. This is the middle value: half the paths fall less, half fall more."
          />
        )}
      </StatGrid>

      {!xl && viewMode !== 'hist' && <CompactOutcome r={r} height={mobile ? 200 : 240} showClear={false} />}

      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <OutcomePanel r={r} height={mobile ? 220 : 280} showClear={false} />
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
