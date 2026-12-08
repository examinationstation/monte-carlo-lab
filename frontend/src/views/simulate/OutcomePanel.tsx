import { useEffect, useId, useMemo, useRef } from 'react'
import type { SimResult } from '../../api/client'
import { ChevronDown } from 'lucide-react'
import { Card, Icon } from '../../components'
import { OutcomeHistogram, PERCENTILE_CHOICES, asHist, percentilePrice, probAtOrBelowStart, probBelow } from '../../charts/sim'
import { rangeFromBin } from '../../charts/sim/selection'
import type { Hist } from '../../charts/distribution/histMath'
import { fmtPct, fmtPercentile, fmtPrice, fmtProb } from '../../lib/format'
import { MISSING } from '../../lib/words'
import { useSimStore } from '../../state/simStore'

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/**
 * The shared bin selection of the histograms. The store holds a price range, so a bin picked in one histogram shows in all.
 * A new run clears it (its bins are different); the first render keeps whatever is already selected.
 */
function useSelectedBin(r: SimResult, hist: Hist | null): { selectedBin: number | null; onSelectBin: (bin: number | null) => void } {
  const selectedRange = useSimStore((s) => s.selectedRange)
  const setSelectedRange = useSimStore((s) => s.setSelectedRange)
  const lastRun = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (lastRun.current !== undefined && lastRun.current !== r.run_id) setSelectedRange(null)
    lastRun.current = r.run_id
  }, [r.run_id, setSelectedRange])
  const selectedBin = selectedRange && hist && selectedRange.bin < hist.counts.length ? selectedRange.bin : null
  const onSelectBin = (bin: number | null) => setSelectedRange(bin == null || !hist ? null : rangeFromBin(hist, bin))
  return { selectedBin, onSelectBin }
}

/** Outcome histogram of the final prices, its percentile select, the compare price and the two probabilities beside it. */
export function OutcomePanel({ r, height, showClear = true }: { r: SimResult; height: number; showClear?: boolean }) {
  const percentile = useSimStore((s) => s.percentile)
  const setPercentile = useSimStore((s) => s.setPercentile)
  const outcomeTarget = useSimStore((s) => s.outcomeTarget)
  const setOutcomeTarget = useSimStore((s) => s.setOutcomeTarget)
  const selectId = useId()
  const targetId = useId()
  const hist = useMemo(() => asHist(r.terminal_hist), [r.terminal_hist])
  const { selectedBin, onSelectBin } = useSelectedBin(r, hist)
  const S0 = finite(r.S0) ? r.S0 : null
  const reqTarget = finite(r.request?.target) ? r.request.target : null
  const target = outcomeTarget ?? reqTarget
  const pValue = percentilePrice(r.quantiles, hist, percentile)
  const belowStart = probAtOrBelowStart(r.stats)
  const belowTarget = target != null ? probBelow(hist, target) : null
  const options = PERCENTILE_CHOICES.includes(percentile) ? PERCENTILE_CHOICES : [...PERCENTILE_CHOICES, percentile].sort((a, b) => a - b)

  return (
    <Card title="Final prices" subtitle="Share of paths by the price they end at" level={3} testId="panel-outcome" className="h-full">
      <div className="mb-3 flex flex-wrap items-end gap-4">
        <div className="grid gap-1">
          <label htmlFor={selectId} className="text-xs font-medium text-ink-2">Percentile</label>
          <span className="relative block min-w-0">
            <select id={selectId} data-testid="percentile-select" className="field w-full appearance-none pr-8" value={percentile} onChange={(e) => setPercentile(Number(e.target.value))}>
              {options.map((p) => (
                <option key={p} value={p}>{cap(fmtPercentile(p))}</option>
              ))}
            </select>
            <Icon icon={ChevronDown} size={16} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-muted" />
          </span>
        </div>
        <div className="grid gap-1">
          <label htmlFor={targetId} className="text-xs font-medium text-ink-2">Price to compare</label>
          <input
            id={targetId}
            data-testid="outcome-target"
            type="number"
            min={0}
            step="any"
            placeholder="e.g. 800"
            className="field num w-32"
            value={outcomeTarget ?? reqTarget ?? ''}
            onChange={(e) => {
              const n = Number(e.target.value)
              setOutcomeTarget(e.target.value.trim() === '' || !Number.isFinite(n) || n <= 0 ? null : n)
            }}
          />
        </div>
      </div>
      <OutcomeHistogram
        hist={hist}
        S0={S0}
        target={target}
        percentile={percentile}
        percentileValue={pValue}
        height={height}
        selectedBin={selectedBin}
        onSelectBin={onSelectBin}
        showClear={showClear}
      />
      <dl className="mt-3 grid gap-2 text-sm">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-ink-2">Chance to end at or below start</dt>
          <dd data-testid="prob-below-start" className="num font-medium text-loss">{belowStart == null ? MISSING : fmtProb(belowStart, { exact: true })}</dd>
        </div>
        {target != null && (
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-ink-2">Chance to end below {fmtPrice(target)} <span className="text-xs text-muted">(from the histogram)</span></dt>
            <dd data-testid="prob-below-target" className="num font-medium text-loss">{belowTarget == null ? MISSING : fmtProb(belowTarget, { exact: true })}</dd>
          </div>
        )}
      </dl>
    </Card>
  )
}

/** Compact histogram for the wide layout, beside the fan: the same selection, and the 5th, median and 95th end prices. */
export function CompactOutcome({ r, height, showClear = true }: { r: SimResult; height: number; showClear?: boolean }) {
  const outcomeTarget = useSimStore((s) => s.outcomeTarget)
  const hist = useMemo(() => asHist(r.terminal_hist), [r.terminal_hist])
  const { selectedBin, onSelectBin } = useSelectedBin(r, hist)
  const S0 = finite(r.S0) ? r.S0 : null
  const reqTarget = finite(r.request?.target) ? r.request.target : null
  const target = outcomeTarget ?? reqTarget
  const ends = [5, 50, 95].map((p) => ({ p, v: percentilePrice(r.quantiles, hist, p) }))
  return (
    <Card title="Outcome spread" subtitle="Where the 5th, median and 95th paths end" level={3} testId="hist-compact" className="h-full">
      <OutcomeHistogram
        hist={hist}
        S0={S0}
        target={target}
        percentile={50}
        percentileValue={ends[1].v}
        height={height}
        variant="compact"
        testId="outcome-histogram-compact"
        selectedBin={selectedBin}
        onSelectBin={onSelectBin}
        showClear={showClear}
      />
      <dl className="mt-2 grid gap-1 text-sm">
        {ends.map(({ p, v }) => (
          <div key={p} className="flex items-baseline justify-between gap-3">
            <dt className="text-ink-2">{cap(fmtPercentile(p))}</dt>
            <dd className="num font-medium text-ink">{v == null ? MISSING : fmtPrice(v)}</dd>
          </div>
        ))}
      </dl>
    </Card>
  )
}

/** The percentile table: the text alternative of the fan and the histogram. */
export function PercentileTable({ r }: { r: SimResult }) {
  const q = r.quantiles
  const last = r.future_dates.length - 1
  const S0 = finite(r.S0) ? r.S0 : null
  const rows = [99, 95, 75, 50, 25, 5, 1]
    .map((p) => ({ p, v: q[`p${String(p).padStart(2, '0')}`]?.[last] }))
    .filter((x): x is { p: number; v: number } => finite(x.v))
  return (
    <Card title="Percentiles" subtitle="End prices at the last day" level={3} testId="panel-percentiles" className="h-full">
      <div className="min-w-0 overflow-x-auto">
        <table data-testid="percentile-table" className="w-full text-sm">
          <caption className="sr-only">End price at each percentile, and the change from the start price</caption>
          <thead>
            <tr className="bg-surface-2 text-xs font-medium text-ink-2">
              <th scope="col" className="h-9 px-3 text-left font-medium">Percentile</th>
              <th scope="col" className="h-9 px-3 text-right font-medium">End price</th>
              <th scope="col" className="h-9 px-3 text-right font-medium">Change</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ p, v }) => {
              const change = S0 != null && S0 > 0 ? v / S0 - 1 : null
              return (
                <tr key={p} className="h-9 border-0 border-t border-solid border-line hover:bg-surface-2">
                  <th scope="row" className="px-3 text-left font-normal text-ink">{cap(fmtPercentile(p))}</th>
                  <td className="num px-3 text-right text-ink">{fmtPrice(v)}</td>
                  <td className={`num px-3 text-right ${change == null ? 'text-muted' : change > 0 ? 'text-gain' : change < 0 ? 'text-loss' : 'text-ink-2'}`}>
                    {change == null ? MISSING : fmtPct(change, { sign: 'always' })}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
