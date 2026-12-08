/**
 * Labels at the right margin of the fan: "95th $1,050", "Median $825", "5th $600". Pure: returns Plotly annotations
 * anchored to the price on the y axis, nudged apart so two labels are never closer than `MIN_LABEL_GAP` px.
 */
import { fmtPrice } from '../../lib/format'
import { fullTokens, type ThemeTokens } from '../plotTheme'

export const MIN_LABEL_GAP = 14

export interface BandLabelSpec {
  key: 'p95' | 'p75' | 'p50' | 'p25' | 'p05'
  text: string
}

const FULL: { key: BandLabelSpec['key']; name: string }[] = [
  { key: 'p95', name: '95th' },
  { key: 'p75', name: '75th' },
  { key: 'p50', name: 'Median' },
  { key: 'p25', name: '25th' },
  { key: 'p05', name: '5th' },
]
const COMPACT_KEYS = new Set(['p95', 'p50', 'p05'])

export interface BandLabelInput {
  /** The quantile price at the right edge of what is shown, by key ("p95", "p50", ...). Missing or non-finite keys are skipped. */
  values: Partial<Record<string, number>>
  yMin: number
  yMax: number
  /** Height of the plot area in px (figure height minus top and bottom margin). */
  plotHeightPx: number
  compact?: boolean
  tokens: ThemeTokens
}

/**
 * Vertical pixel positions (from the top of the plot) after collision avoidance. `want` is sorted top to bottom.
 * Labels are pushed down to keep `gap` between neighbours; if the last one then leaves the plot, the stack moves up.
 */
export function spreadLabels(want: number[], plotHeightPx: number, gap: number = MIN_LABEL_GAP): number[] {
  const out = want.slice()
  for (let i = 1; i < out.length; i++) if (out[i] < out[i - 1] + gap) out[i] = out[i - 1] + gap
  const over = out.length ? out[out.length - 1] - plotHeightPx : 0
  if (over > 0) for (let i = 0; i < out.length; i++) out[i] -= over
  for (let i = out.length - 2; i >= 0; i--) if (out[i] > out[i + 1] - gap) out[i] = out[i + 1] - gap
  return out
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function bandLabelAnnotations(i: BandLabelInput): any[] {
  const t = fullTokens(i.tokens)
  const span = i.yMax - i.yMin
  if (!(span > 0) || !(i.plotHeightPx > 0)) return []
  const rows = FULL.filter((r) => (!i.compact || COMPACT_KEYS.has(r.key)) && Number.isFinite(i.values[r.key]))
    .map((r) => ({ ...r, v: i.values[r.key] as number }))
    .sort((a, b) => b.v - a.v)
  const want = rows.map((r) => ((i.yMax - r.v) / span) * i.plotHeightPx)
  const placed = spreadLabels(want, i.plotHeightPx)
  return rows.map((r, k) => ({
    xref: 'paper',
    x: 1,
    xanchor: 'left',
    xshift: 6,
    yref: 'y',
    y: r.v,
    yanchor: 'middle',
    yshift: want[k] - placed[k], // positive moves up; labels pushed down get a negative shift
    text: `${r.name} ${fmtPrice(r.v, { dp: Math.abs(r.v) < 10 ? 2 : 0 })}`,
    showarrow: false,
    align: 'left',
    name: `band-label-${r.key}`,
    font: { color: r.key === 'p50' ? t.text : t.text3, size: i.compact ? 11 : 12, family: t.fontSans },
  }))
}
