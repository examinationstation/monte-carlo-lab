import { BadgeCheck, ChartColumn, Crosshair, Mountain, OctagonX, Scale, ShieldAlert, SlidersHorizontal, TrendingDown, TrendingUp, Waypoints } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import {
  Advanced, ChartCard, InfoTip, ControlCard, EmptyState, Field, FormSection, Icon, NumberField, PageHeader, SampleBadge, Section, Segmented, StatGrid, StatTile, WarningList,
  type ChartMode,
} from '../../components'
import { DensitySurfaceChart } from '../../charts/distribution/DensitySurfaceChart'
import { DistributionChart } from '../../charts/distribution/DistributionChart'
import { histBinWidth, targetStopProbs, varCvar } from '../../charts/distribution/histMath'
import { detectWebGL } from '../../charts/usePlotly'
import { MISSING, engineName, minus, plainWords } from '../../lib/words'
import { useResultStore } from '../../state/resultStore'

const fmtPrice = (v: number) => (Number.isFinite(v) ? minus(v.toLocaleString('en-US', { maximumFractionDigits: 2 })) : MISSING)
const fmtPct = (v: number | null | undefined, digits = 2) => (v == null || !Number.isFinite(v) ? MISSING : minus(`${(v * 100).toFixed(digits)}%`))
const PRESETS = [
  { value: '90', label: '90%' },
  { value: '95', label: '95%' },
  { value: '99', label: '99%' },
]
const HIST_H = 400
const SURFACE_H = 460

export default function DistributionView() {
  const sim = useResultStore((s) => s.lastSim)
  const [confPct, setConfPct] = useState(95)
  const [target, setTarget] = useState<number | null>(null)
  const [stop, setStop] = useState<number | null>(null)
  const [surfaceMode, setSurfaceMode] = useState<ChartMode>('3d')
  const surfaceRef = useRef<HTMLDivElement | null>(null)
  const webgl = useMemo(() => detectWebGL(), [])

  const hist = sim?.terminal_hist
  const S0 = sim?.S0 ?? NaN
  const vc = useMemo(() => (hist ? varCvar(hist, confPct / 100, S0) : null), [hist, confPct, S0])
  const probs = useMemo(() => (hist ? targetStopProbs(hist, target, stop) : null), [hist, target, stop])

  if (!sim || !hist || !vc || !probs) {
    return (
      <section aria-label="Distribution" className="grid min-w-0 gap-5" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
        <PageHeader view="distribution" />
        <EmptyState
          icon={ChartColumn}
          title="No simulation yet"
          hint="Run a simulation first to see where the paths end up."
          actions={[
            { label: 'Go to Simulate', icon: Waypoints, onClick: () => { location.hash = '#/simulate' } },
          ]}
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
  const c = confPct.toFixed(1)
  const tail = (100 - confPct).toFixed(1)
  const isSample = sim.data.is_sample
  const surfaceFlat = surfaceMode === '2d' || !webgl
  const origin = { symbol: sim.data.symbol, runLabel: `${engineName(sim.engine)}, ${sim.n_paths.toLocaleString('en-US')} paths, ${sim.horizon_days} days` }

  return (
    <section aria-label="Distribution" className="stagger grid min-w-0 max-w-full gap-5" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <PageHeader
        view="distribution"
        chips={isSample ? <SampleBadge /> : undefined}
      />

      <Section id="dist-settings" title="Settings" icon={SlidersHorizontal} reveal={false}>
      <ControlCard
        title="Risk"
        icon={SlidersHorizontal}
        ariaLabel="Distribution settings"
      >
        <FormSection title="Confidence" icon={ShieldAlert} help="How sure you want to be. At 95%, the Value at Risk line is the end price that only 5 in 100 paths fall below. You can also drag that line on the chart.">
          <div className="flex min-w-0 flex-wrap items-end gap-3" style={{ gridColumn: '1 / -1' }}>
            <Segmented
              label="Confidence preset"
              options={PRESETS}
              value={PRESETS.some((p) => Number(p.value) === confPct) ? String(confPct) : ''}
              onChange={(v) => setConfPct(Number(v))}
            />
            <div className="min-w-[220px] flex-1">
              <Field label="Confidence level" htmlFor="dist-conf" help="Tab here, then use the arrow keys (0.1% steps).">
                <div className="flex items-center gap-3">
                  <input
                    id="dist-conf"
                    type="range"
                    min={80}
                    max={99.9}
                    step={0.1}
                    value={confPct}
                    onChange={(e) => setConfPct(Number(e.target.value))}
                    className="h-9 min-w-0 flex-1 cursor-pointer accent-[var(--accent-1)]"
                  />
                  <output aria-live="polite" data-testid="conf-readout" className="num w-16 shrink-0 text-right text-sm font-semibold">{confPct.toFixed(1)}%</output>
                </div>
              </Field>
            </div>
          </div>
        </FormSection>
        <Advanced persistKey="distribution-form" defaultOpen={touchSet}>
        <FormSection title="Levels" icon={Crosshair} help="Enter prices to read off how likely the simulation ends at or beyond them.">
          <div className="grid min-w-0 gap-1.5">
            <NumberField label="Target price" value={target} onChange={setTarget} min={0} step="any" hint={`Today ${fmtPrice(S0)}`} help="Chance estimates come from the histogram." />
            <div data-testid="p-target" className="text-sm" title="Chance the price ends at or above the target, estimated from the histogram">
              At or above target: <strong className="num text-up">{fmtPct(probs.pAbove, 1)}</strong>
            </div>
          </div>
          <div className="grid min-w-0 gap-1.5">
            <NumberField label="Stop price" value={stop} onChange={setStop} min={0} step="any" />
            <div data-testid="p-stop" className="text-sm" title="Chance the price ends at or below the stop, estimated from the histogram">
              At or below stop: <strong className="num text-down">{fmtPct(probs.pBelow, 1)}</strong>
            </div>
          </div>
          {touchSet && (
            <div className="glass lozenge p-3 text-sm" data-testid="api-touch" style={{ gridColumn: '1 / -1' }}>
              <strong>Touch chance</strong>
              <InfoTip text="Exact, path based, from the run. Touching at any step makes these at least as large as the end of horizon chances above." />
              {sim.request.target != null && <> target {fmtPrice(sim.request.target)}: {fmtPct(sim.stats.p_touch_target, 1)}.</>}
              {sim.request.stop != null && <> stop {fmtPrice(sim.request.stop)}: {fmtPct(sim.stats.p_touch_stop, 1)}.</>}
            </div>
          )}
        </FormSection>
        </Advanced>
      </ControlCard>
      </Section>

      <Section id="dist-key" title="Key numbers" icon={Scale} reveal={false}>
      <StatGrid>
        <StatTile
          testId="metric-card" label={`Value at Risk ${c}% price`} value={fmtPrice(vc.varPrice)} icon={ShieldAlert} tone="down"
          help={`Value at Risk as a price: only ${tail} in 100 simulated paths end below it. Read from the histogram, so approximate.`}
        />
        <StatTile
          testId="metric-card" label={`Value at Risk ${c}% loss`} value={fmtPct(vc.varLoss)} icon={TrendingDown} tone="down"
          help="The same cut off as a loss against today's price: today's price minus the Value at Risk price, divided by today's price. Positive means a loss, the same sign as the API."
        />
        <StatTile
          testId="metric-card" label={`Expected Shortfall ${c}% price`} value={fmtPrice(vc.cvarPrice)} icon={OctagonX} tone="down"
          help="The average end price over the worst paths, those at or below the Value at Risk price. It shows how deep the bad cases go."
        />
        <StatTile
          testId="metric-card" label={`Expected Shortfall ${c}% loss`} value={fmtPct(vc.cvarLoss)} icon={TrendingDown} tone="down"
          help="The average loss in the worst paths, as a share of today's price."
        />
        <StatTile
          label="Median end price" value={fmtPrice(sim.stats.median_terminal)} icon={Scale} tone="accent"
          help="The middle end price from the simulation: half of the paths finish above it and half below. From all simulated paths."
        />
        <StatTile
          label="Chance of a gain" value={fmtPct(sim.stats.p_up, 1)} icon={TrendingUp} tone="up"
          help="The chance of finishing higher than today: the share of simulated paths that end above the starting price."
        />
      </StatGrid>
      </Section>

      <Section id="dist-histogram" title="Where paths end" icon={ChartColumn} reveal={false} className="grid min-w-0 gap-5">
      <ChartCard
        title="Terminal price distribution"
        subtitle={`${sim.data.symbol} · ${sim.horizon_days} days · ${sim.n_paths.toLocaleString('en-US')} paths`}
        icon={ChartColumn}
        info="Taller bars mean more paths ended at that price. The dashed line is Value at Risk and the long dashed line is Expected Shortfall. Drag the Value at Risk line to change the confidence level."
        summary={`Value at Risk ${c}% price ${fmtPrice(vc.varPrice)}, Expected Shortfall ${c}% price ${fmtPrice(vc.cvarPrice)}, today ${fmtPrice(S0)}.`}
        galleryOrigin={origin}
        isSample={isSample}
        height={HIST_H}
        testId="panel-distribution"
        footer={<span data-testid="hist-note">Histogram estimate, bin width {fmtPrice(binW)}</span>}
      >
        {({ height }) => (
          <div style={{ width: '100%', maxWidth: '100%', minWidth: 0, overflow: 'hidden' }}>
            <DistributionChart
              hist={hist}
              kde={sim.terminal_kde}
              S0={S0}
              varPrice={vc.varPrice}
              cvarPrice={vc.cvarPrice}
              confidence={confPct / 100}
              onConfidenceChange={setConf}
              height={height}
            />
          </div>
        )}
      </ChartCard>

      <div className="glass lozenge flex min-w-0 items-start gap-3 p-4 text-sm" data-testid="api-reference">
        <Icon icon={BadgeCheck} size={18} className="mt-0.5 shrink-0 text-accent" />
        <div className="min-w-0">
          {apiRef ? (
            <>
              <strong>API exact:</strong> Value at Risk {apiRef.tag}% {fmtPct(apiRef.v)}, Expected Shortfall {apiRef.tag}% {fmtPct(apiRef.c)}.{' '}
              <span data-testid="agree" className={agree ? 'text-up' : 'text-warn'} title={`Tolerance plus or minus ${fmtPrice(binW / 2)} (half a bin width)`}>
                {agree ? 'Histogram agrees within half a bin.' : 'Histogram differs by more than half a bin.'}
              </span>
            </>
          ) : (
            <>The API gives exact values only at 95% and 99%. Pick one to compare.</>
          )}
        </div>
      </div>

      </Section>

      <Section id="dist-surface" title="Density over time" icon={Mountain} reveal={false} className="grid min-w-0 gap-5">
      <ChartCard
        title="Density across horizons"
        icon={Mountain}
        info="Each slice is the spread of returns at one horizon: tall and narrow early, flat and wide later. The surface line follows the median return; dotted floor lines are the 5th and 95th percentiles. Return is the end price over the starting price, minus 1, per horizon, from the display paths. Drag to rotate, scroll to zoom."
        summary="Surface of return density by horizon, computed from the displayed simulation paths."
        galleryOrigin={origin}
        mode={webgl ? surfaceMode : '2d'}
        onModeChange={setSurfaceMode}
        modeLabels={{ '2d': '2D heatmap', '3d': '3D surface' }}
        disable3d={webgl ? false : 'Needs WebGL'}
        cameraRef={surfaceRef}
        cameraPresets
        isSample={isSample}
        height={SURFACE_H}
        testId="panel-density-surface"
      >
        {({ height }) => <DensitySurfaceChart paths={sim.display_paths} S0={S0} height={height} flat={surfaceFlat} cameraRef={surfaceRef} />}
      </ChartCard>

      <WarningList warnings={(sim.warnings ?? []).map((w) => plainWords(w))} />
      </Section>
    </section>
  )
}
