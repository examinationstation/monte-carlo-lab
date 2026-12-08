import type { SimResult } from '../../api/client'
import { fmtPrice, fmtProb } from '../../lib/format'

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** Phone only: a bar stuck to the bottom with the median end price and the chance of a gain. Pressing it shows the results. */
export function ResultSummary({ r, onShow }: { r: SimResult; onShow: () => void }) {
  const last = r.future_dates.length - 1
  const p50 = r.quantiles?.p50?.[last]
  const median = finite(p50) ? p50 : r.stats.median_terminal
  return (
    <div className="sticky-summary" data-testid="result-summary">
      <button
        type="button"
        onClick={onShow}
        className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 border-0 bg-transparent px-1 text-left text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span className="min-w-0">
          <span className="block text-xs text-ink-2">Median end price</span>
          <span className="num block font-semibold">{fmtPrice(median)}</span>
        </span>
        <span className="min-w-0 text-right">
          <span className="block text-xs text-ink-2">Chance of a gain</span>
          <span className="num block font-semibold">{fmtProb(r.stats.p_up)}</span>
        </span>
        <span className="sr-only">, show results</span>
      </button>
    </div>
  )
}
