import { useEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import { ChartTooltip, FOCUS, MOTION, buttonClass, useMotionPrefs } from '../../components'
import { fmtPrice } from '../../lib/format'
import type { Hist } from '../distribution/histMath'
import { readThemeTokens, useThemeVersion } from '../plotTheme'
import { plotlyIfLoaded, usePlotly } from '../usePlotly'
import { binAt, binRows, buildHistFigure, scaleBars, type HistFigure, type HistVariant } from './histFigure'

export interface OutcomeHistogramProps {
  hist: Hist | null
  S0: number | null
  target: number | null
  percentile: number
  percentileValue: number | null
  height: number
  /** panel (default), compact (beside the fan) or main (the chart card). */
  variant?: HistVariant
  /** The highlighted bin. Its bars take the accent and the others dim. */
  selectedBin?: number | null
  /** A bar is clicked, or a bin is picked with Enter or Space. null clears the selection (Escape, Clear selection). */
  onSelectBin?: (bin: number | null) => void
  testId?: string
  /** Show the Clear selection button under the chart (default true). The simulator puts it in its own fixed status line instead. */
  showClear?: boolean
}

/** A bin under the pointer or the keyboard, with its tooltip anchor in plot box pixels. */
interface Tip {
  bin: number
  x: number
  y: number
}

const KEY_LABEL = 'Histogram of final prices. Use the arrow keys to pick a price range, Enter to select.'
const KEY_LABELS: Record<HistVariant, string> = {
  panel: KEY_LABEL,
  main: 'Histogram of final prices, full view. Use the arrow keys to pick a price range, Enter to select.',
  compact: 'Outcome spread, final prices summary. Use the arrow keys to pick a price range, Enter to select.',
}

/** The width given to a bin with no width (sigma 0), as in histFigure. */
const tinyStep = (edge: number) => Math.max(Math.abs(edge) * 0.01, 0.5)

/**
 * Histogram of the final prices. Plotly draws the bars; the tooltip is HTML. Pointer and keyboard both pick a bin:
 * arrows move the active bin (its tooltip shows), Enter or Space selects it, Escape clears the selection.
 * Hovering never redraws the figure: the figure depends on the data, the variant and the selection only.
 */
export function OutcomeHistogram({
  hist, S0, target, percentile, percentileValue, height, variant = 'panel', selectedBin = null, onSelectBin, testId = 'outcome-histogram', showClear = true,
}: OutcomeHistogramProps) {
  const themeVersion = useThemeVersion()
  const { enabled } = useMotionPrefs()
  const box = useRef<HTMLDivElement | null>(null)
  const [hover, setHover] = useState<Tip | null>(null)
  const [kb, setKb] = useState<Tip | null>(null)
  const [focused, setFocused] = useState(false)

  const n = hist ? hist.counts.length : 0
  const sel = selectedBin != null && Number.isInteger(selectedBin) && selectedBin >= 0 && selectedBin < n ? selectedBin : null
  /** The bin with the most paths: where the keyboard starts when nothing is selected. */
  const modeBin = useMemo(() => {
    if (!hist) return 0
    let best = 0
    for (let i = 1; i < hist.counts.length; i++) if (hist.counts[i] > hist.counts[best]) best = i
    return best
  }, [hist])

  const fig: HistFigure | null = useMemo(
    () => (hist ? buildHistFigure(hist, { tokens: readThemeTokens(), S0, target, percentile, percentileValue, variant, selectedBin: sel }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hist, S0, target, percentile, percentileValue, themeVersion, variant, sel],
  )

  // Grow-in: once per new histogram (per run), the bars start at zero and rise over --dur-slow. `k` is the bar scale. It lives
  // in a ref, so the grow never re-renders the component. Under reduced motion or in tests it starts at 1 (no grow).
  const grow = useRef<{ k: number; running: boolean }>({ k: 1, running: false })
  useEffect(() => {
    grow.current = { k: enabled && hist ? 0 : 1, running: false }
  }, [hist, enabled])
  const { ref, drawCount } = usePlotly(() => (fig ? scaleBars(fig, grow.current.k) : null), [fig, hist, enabled])

  useEffect(() => {
    const g = grow.current
    if (!fig || g.k >= 1 || g.running || drawCount === 0) return
    const el = ref.current
    const P = plotlyIfLoaded()
    if (!el || !P) return
    g.running = true
    const start = g.k
    const t0 = performance.now()
    let frame = 0
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / MOTION.slow)
      const eased = 1 - Math.pow(1 - t, 3)
      g.k = start + (1 - start) * eased
      void Promise.resolve(P.restyle(el, { y: [fig.barY.map((v) => v * g.k)] }, [0])).catch(() => undefined)
      if (t < 1) frame = requestAnimationFrame(step)
      else {
        g.k = 1
        g.running = false
      }
    }
    frame = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(frame)
      g.running = false
    }
  }, [drawCount, fig, hist, enabled, ref])

  if (!hist) {
    return (
      <div className="flex items-center justify-center text-sm text-muted" style={{ height }}>
        No histogram in this result
      </div>
    )
  }

  /** The bin under a pointer position, or null outside the bars. */
  const tipAt = (clientX: number, clientY: number): Tip | null => {
    const g = fig?.geometry
    const el = box.current
    if (!g || !el) return null
    const r = el.getBoundingClientRect()
    const px = clientX - r.left
    const py = clientY - r.top
    const m = g.margin
    const w = r.width - m.l - m.r
    if (w <= 0 || px < m.l || px > m.l + w || py < m.t || py > r.height - m.b) return null
    const x = g.xMin + ((px - m.l) / w) * (g.xMax - g.xMin)
    // The drawn range: a zero width bin (sigma 0) is drawn one tiny step wide, so it stays hittable.
    const first = g.edges[0]
    const last = Math.max(g.edges[g.edges.length - 1], first + tinyStep(first))
    const bin = binAt(g.edges, x)
    return bin < 0 || x < first || x > last ? null : { bin, x: px, y: py }
  }

  /** The tooltip anchor of a bin's centre, for the keyboard. */
  const tipForBin = (bin: number): Tip | null => {
    const g = fig?.geometry
    const el = box.current
    if (!g || !el) return null
    const m = g.margin
    const w = Math.max(0, el.clientWidth - m.l - m.r)
    const xc = (g.edges[bin] + g.edges[bin + 1]) / 2
    return { bin, x: m.l + ((xc - g.xMin) / (g.xMax - g.xMin)) * w, y: m.t }
  }

  const activeBin = kb?.bin ?? sel ?? modeBin
  const shown = hover ?? (focused ? kb : null)
  const info = shown && fig ? binRows(fig.geometry, shown.bin) : null
  const selectedLo = sel != null ? fmtPrice(hist.bin_edges[sel]) : null
  const selectedHi = sel != null ? fmtPrice(hist.bin_edges[sel + 1]) : null

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || n === 0) return
    // Ctrl or Meta with Enter is the run shortcut: let it reach the shortcut handler.
    if (e.ctrlKey || e.metaKey) return
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      const next = Math.min(n - 1, Math.max(0, activeBin + (e.key === 'ArrowRight' ? 1 : -1)))
      setKb(tipForBin(next))
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onSelectBin?.(activeBin)
    } else if (e.key === 'Escape' && sel != null) {
      e.preventDefault()
      e.stopPropagation()
      onSelectBin?.(null)
    }
  }

  const onFocus = (e: FocusEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return
    setFocused(true)
    setKb(tipForBin(activeBin))
  }

  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false)
  }

  const onMove = (e: PointerEvent<HTMLDivElement>) => setHover(tipAt(e.clientX, e.clientY))

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return
    const tip = tipAt(e.clientX, e.clientY)
    if (tip) onSelectBin?.(tip.bin)
  }

  return (
    <div className="min-w-0">
      <div
        ref={box}
        data-testid={testId}
        role="group"
        aria-label={KEY_LABELS[variant]}
        tabIndex={0}
        className={`relative min-w-0 rounded-sm ${FOCUS}`}
        style={{ height }}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        onClick={onClick}
        onKeyDown={onKeyDown}
        onFocus={onFocus}
        onBlur={onBlur}
      >
        <div ref={ref} aria-hidden="true" style={{ width: '100%', height }} />
        <ChartTooltip x={shown?.x ?? 0} y={shown?.y ?? 0} header={info?.header ?? ''} rows={info?.rows ?? []} visible={info != null} containerRef={box} />
      </div>
      <span role="status" aria-live="polite" className="sr-only">
        {selectedLo != null && selectedHi != null ? `Selected final prices from ${selectedLo} to ${selectedHi}.` : ''}
      </span>
      {showClear && (
        <div className="flex h-8 items-center justify-end gap-3">
          {sel != null && (
            <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => onSelectBin?.(null)}>
              Clear selection
            </button>
          )}
        </div>
      )}
    </div>
  )
}
