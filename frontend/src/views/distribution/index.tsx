import { BadgeCheck, ChartColumn, Crosshair, Mountain, OctagonX, Scale, ShieldAlert, SlidersHorizontal, TrendingDown, TrendingUp, Waypoints } from 'lucide-react'
import { useMemo, useState } from 'react'
import {
  Advanced, ChartCard, InfoTip, ControlCard, EmptyState, FormSection, Icon, NumberField, PageHeader, SampleBadge, Section, Segmented, SliderField, StatCard, StatGrid, WarningList,
} from '../../components'
import { DensityHeatmapChart } from '../../charts/distribution/DensityHeatmapChart'
import { DistributionChart } from '../../charts/distribution/DistributionChart'
import { histBinWidth, targetStopProbs, varCvar } from '../../charts/distribution/histMath'
import { fmtInt, fmtNumber, fmtPct, fmtPrice } from '../../lib/format'
import { engineName, plainWords } from '../../lib/words'
import { useResultStore } from '../../state/resultStore'

const PRESETS = [
  { value: '90', label: '90%' },
  { value: '95', label: '95%' },
  { value: '99', label: '99%' },
]
const HIST_H = 400
const HEATMAP_H = 440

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
      <section aria-label="Distribution" className="grid min-w-0 gap-6" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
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
  const c = fmtNumber(confPct, { dp: 1 })
  const tail = fmtNumber(100 - confPct, { dp: 1 })
  const isSample = sim.data.is_sample
  const origin = { symbol: sim.data.symbol, runLabel: `${engineName(sim.engine)}, ${fmtInt(sim.n_paths)} paths, ${sim.horizon_days} days` }

  return (
    <section aria-label="Distribution" className="grid min-w-0 max-w-full gap-6" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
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
            <div className="flex min-w-[240px] flex-1 items-end gap-3">
              <div className="min-w-0 flex-1">
                <SliderField
                  label="Confidence level"
                  value={confPct}
                  onChange={(v) => setConfPct(Math.min(99.9, Math.max(80, Math.round(v * 10) / 10)))}
                  min={80}
                  max={99.9}
                  step={0.1}
                  unit="%"
                  format={(v) => fmtNumber(v, { dp: 1 }) + '%'}
                  help="Use the arrow keys for 0.1% steps."
                  testId="conf"
                />
              </div>
              <output aria-live="polite" data-testid="conf-readout" className="num w-16 shrink-0 pb-1 text-right text-sm font-semibold">{fmtNumber(confPct, { dp: 1 })}%</output>
            </div>
          </div>
        </FormSection>
        <Advanced persistKey="distribution-form" defaultOpen={touchSet}>
        <FormSection title="Levels" icon={Crosshair} help="Enter prices to read off how likely the simulation ends at or beyond them.">
          <div className="grid min-w-0 gap-1.5">
            <NumberField label="Target price" value={target} onChange={setTarget} min={0} step="any" hint={`Today ${fmtPrice(S0)}`} help="Chance estimates come from the histogram." />
            <div data-testid="p-target" className="text-sm" title="Chance the price ends at or above the target, estimated from the histogram">
              At or above target: <strong className="num text-gain">{fmtPct(probs.pAbove)}</strong>
            </div>
          </div>
          <div className="grid min-w-0 gap-1.5">
            <NumberField label="Stop price" value={stop} onChange={setStop} min={0} step="any" />
            <div data-testid="p-stop" className="text-sm" title="Chance the price ends at or below the stop, estimated from the histogram">
              At or below stop: <strong className="num text-loss">{fmtPct(probs.pBelow)}</strong>
            </div>
          </div>
          {touchSet && (
            <div className="rounded-md border border-line bg-surface-2 p-3 text-sm" data-testid="api-touch" style={{ gridColumn: '1 / -1' }}>
              <strong>Touch chance</strong>
              <InfoTip text="Exact, path based, from the run. Touching at any step makes these at least as large as the end of horizon chances above." />
              {sim.request.target != null && <> target {fmtPrice(sim.request.target)}: {fmtPct(sim.stats.p_touch_target)}.</>}
              {sim.request.stop != null && <> stop {fmtPrice(sim.request.stop)}: {fmtPct(sim.stats.p_touch_stop)}.</>}
            </div>
          )}
        </FormSection>
        </Advanced>
      </ControlCard>
      </Section>

      <Section id="dist-key" title="Key numbers" icon={Scale} reveal={false}>
      <StatGrid>
        <StatCard
          testId="metric-card" label={`Value at Risk ${c}% price`} value={vc.varPrice} format={(v) => fmtPrice(v)} icon={ShieldAlert} tone="loss"
          help={`Value at Risk as a price: only ${tail} in 100 simulated paths end below it. Read from the histogram, so approximate.`}
        />
        <StatCard
          testId="metric-card" label={`Value at Risk ${c}% loss`} value={vc.varLoss} format={(v) => fmtPct(v, { dp: 2 })} icon={TrendingDown} tone="loss"
          help="The same cut off as a loss against today's price: today's price minus the Value at Risk price, divided by today's price. Positive means a loss, the same sign as the API."
        />
        <StatCard
          testId="metric-card" label={`Expected Shortfall ${c}% price`} value={vc.cvarPrice} format={(v) => fmtPrice(v)} icon={OctagonX} tone="loss"
          help="The average end price over the worst paths, those at or below the Value at Risk price. It shows how deep the bad cases go."
        />
        <StatCard
          testId="metric-card" label={`Expected Shortfall ${c}% loss`} value={vc.cvarLoss} format={(v) => fmtPct(v, { dp: 2 })} icon={TrendingDown} tone="loss"
          help="The average loss in the worst paths, as a share of today's price."
        />
        <StatCard
          label="Median end price" value={sim.stats.median_terminal} format={(v) => fmtPrice(v)} icon={Scale} tone="accent"
          help="The middle end price from the simulation: half of the paths finish above it and half below. From all simulated paths."
        />
        <StatCard
          label="Chance of a gain" value={sim.stats.p_up} format={(v) => fmtPct(v)} icon={TrendingUp} tone="gain"
          help="The chance of finishing higher than today: the share of simulated paths that end above the starting price."
        />
      </StatGrid>
      </Section>

      <Section id="dist-histogram" title="Where paths end" icon={ChartColumn} reveal={false} className="grid min-w-0 gap-5">
      <ChartCard
        title="Terminal price distribution"
        subtitle={`${sim.data.symbol} · ${sim.horizon_days} days · ${fmtInt(sim.n_paths)} paths`}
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

      <div className="card flex min-w-0 items-start gap-3 text-sm" data-testid="api-reference">
        <Icon icon={BadgeCheck} size={16} className="mt-0.5 shrink-0 text-accent" />
        <div className="min-w-0">
          {apiRef ? (
            <>
              <strong>API exact:</strong> Value at Risk {apiRef.tag}% {fmtPct(apiRef.v, { dp: 2 })}, Expected Shortfall {apiRef.tag}% {fmtPct(apiRef.c, { dp: 2 })}.{' '}
              <span data-testid="agree" className={agree ? 'text-gain' : 'text-warning'} title={`Tolerance plus or minus ${fmtPrice(binW / 2)} (half a bin width)`}>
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
        info="Each row is one horizon. Colour shows how many paths end near each price: the stronger the colour, the more paths. The solid line follows the median price; dotted lines are the 5th and 95th percentiles. Built from the display paths."
        summary="Heatmap of end price by horizon, computed from the displayed simulation paths."
        galleryOrigin={origin}
        isSample={isSample}
        height={HEATMAP_H}
        testId="panel-density-heatmap"
      >
        {({ height }) => <DensityHeatmapChart paths={sim.display_paths} S0={S0} height={height} />}
      </ChartCard>

      <WarningList warnings={(sim.warnings ?? []).map((w) => plainWords(w))} />
      </Section>
    </section>
  )
}
