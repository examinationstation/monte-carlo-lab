import type { CSSProperties, ReactNode, RefObject } from 'react'
import { readableOn, withAlpha, type ThemeTokens } from './plotTheme'
import { loadPlotly, usePlotlyReady } from './usePlotly'

export const toolbarBtn: CSSProperties = {
  background: 'var(--panel)',
  color: 'var(--text-dim)',
  border: '1px solid var(--panel-border)',
  borderRadius: 8,
  padding: '2px 10px',
  fontSize: 12,
  cursor: 'pointer',
}

/** Shared plot margins so stacked time-series charts (PathFan, VolFan) align on the x axis. */
export const ALIGNED_MARGIN = { l: 64, r: 24, t: 36, b: 40 }

export function downloadText(text: string, filename: string, mime = 'text/csv') {
  const url = URL.createObjectURL(new Blob([text], { type: mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Escape one CSV cell. */
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return ''
  const s = typeof v === 'number' ? String(v) : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function rowsToCsv(rows: unknown[][]): string {
  return rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n'
}

export function sortQuantileKeys(keys: string[]): string[] {
  return [...keys].sort((a, b) => parseFloat(a.slice(1)) - parseFloat(b.slice(1)))
}

/**
 * Band traces from quantiles: p95/p05 (90%), p75/p25 (50%) filled with tonexty, p50 line.
 * `scale` multiplies every y (e.g. 100 for percent). Tokens only.
 */
export function bandTraces(
  dates: string[],
  q: Record<string, number[]>,
  t: ThemeTokens,
  scale = 1,
  hoverFmt = ',.2f',
  suffix = '',
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): any[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const out: any[] = []
  const has = (k: string) => Array.isArray(q[k]) && q[k].length > 0
  const y = (k: string) => q[k].map((v) => (scale === 1 ? v : v * scale))
  const base = (k: string, extra: Record<string, unknown>) => ({
    type: 'scatter',
    mode: 'lines',
    name: k,
    x: dates,
    y: y(k),
    showlegend: false,
    hovertemplate: `${k}: %{y:${hoverFmt}}${suffix}<extra></extra>`,
    ...extra,
  })
  const edge90 = { color: withAlpha(t.accent, 0.55), width: 0.75 }
  const edge50 = { color: withAlpha(t.accent, 0.8), width: 0.75 }
  if (has('p95') && has('p05')) {
    out.push(base('p95', { line: edge90 }))
    out.push(base('p05', { line: edge90, fill: 'tonexty', fillcolor: withAlpha(t.accent, 0.18) }))
  }
  if (has('p75') && has('p25')) {
    out.push(base('p75', { line: edge50 }))
    out.push(base('p25', { line: edge50, fill: 'tonexty', fillcolor: withAlpha(t.accent, 0.3) }))
  }
  if (has('p50')) out.push(base('p50', { line: { color: t.text, width: 2.5 } }))
  return out
}

export interface PlotFrameProps {
  plotRef: RefObject<HTMLDivElement | null>
  height: number
  hasData: boolean
  emptyText: string
  /** Builds the CSV text on click */
  csv?: () => string
  csvName?: string
  pngName?: string
  testId?: string
  /** Extra toolbar content (left side) */
  left?: ReactNode
  isSample?: boolean
}

/**
 * Stable tree (the plot div never remounts) with empty state and PNG/CSV buttons.
 * The ref div is always rendered so usePlotly's observers stay attached when data arrives later.
 */
export function PlotFrame(p: PlotFrameProps) {
  const plotlyReady = usePlotlyReady()
  return (
    <div style={{ position: 'relative' }} data-testid={p.testId}>
      {!p.hasData && (
        <div style={{ height: p.height, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-dim)' }}>
          {p.emptyText}
        </div>
      )}
      {p.hasData && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 6, padding: '2px 8px' }}>
          {p.left}
          {p.isSample && (
            <span style={{ background: 'var(--c1)', color: '#000', fontWeight: 700, fontSize: 11, letterSpacing: 1, padding: '2px 8px', borderRadius: 6 }}>
              SAMPLE
            </span>
          )}
          <button
            type="button"
            style={toolbarBtn}
            aria-label="Export PNG"
            onClick={() => {
              const el = p.plotRef.current
              if (el) void loadPlotly().then((P) => P.downloadImage(el, { format: 'png', filename: p.pngName ?? 'chart', width: 1400, height: 700 }))
            }}
          >
            PNG
          </button>
          {p.csv && (
            <button type="button" style={toolbarBtn} aria-label="Export CSV" onClick={() => downloadText(p.csv!(), p.csvName ?? 'chart.csv')}>
              CSV
            </button>
          )}
        </div>
      )}
      {p.hasData && !plotlyReady && (
        <div
          role="status"
          aria-label="Loading chart"
          data-testid="chart-skeleton"
          style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: p.height, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-dim)', background: 'var(--panel, transparent)', pointerEvents: 'none' }}
        >
          Loading chart...
        </div>
      )}
      <div ref={p.plotRef} style={{ width: '100%', height: p.height, display: p.hasData ? 'block' : 'none' }} />
    </div>
  )
}


/**
 * Per-cell value annotations whose text colour is chosen from the cell's actual fill
 * (heatmap texttemplate only supports one colour for all cells).
 */
export function cellAnnotations(
  z: number[][],
  xs: string[],
  ys: string[],
  xref: string,
  yref: string,
  fillAt: (v: number) => string,
  t: ThemeTokens,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): any[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const out: any[] = []
  z.forEach((row, i) =>
    row.forEach((v, j) => {
      if (!Number.isFinite(v) || ys[i] === undefined || xs[j] === undefined) return
      out.push({
        // Position by category INDEX: a numeric-looking label ("10", "2017") would be read as a
        // coordinate and stretch the category axis (Wave 5 browser bug).
        xref, yref, x: j, y: i, text: v.toFixed(2), showarrow: false,
        font: { color: readableOn(fillAt(v), t), size: 12 },
      })
    }),
  )
  return out
}

/** Shared x range for PathFan and VolFan so stacked charts line up in time. */
export function fanXRange(historyDates: string[] | undefined | null, futureDates: string[]): [string, string] | undefined {
  const first = historyDates && historyDates.length > 0 ? historyDates[0] : futureDates[0]
  const last = futureDates[futureDates.length - 1]
  return first && last ? [first, last] : undefined
}
