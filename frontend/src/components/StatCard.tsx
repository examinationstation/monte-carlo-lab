import { ArrowDown, ArrowUp } from 'lucide-react'
import type { ReactNode } from 'react'
import { MINUS, MISSING } from '../lib/words'
import { TONE_TEXT, canonTone, type Tone } from './Badge'
import { useCountUp } from './hooks'
import { Icon, type LucideIcon } from './icons'
import { InfoTip } from './Tooltip'

export interface StatCardProps {
  label: string
  /** The number (or node) from the API. null / undefined / NaN renders "Not available", never a made up 0. */
  value: number | ReactNode | null | undefined
  /** Turns a number into the displayed text. Default: String(value). */
  format?: (n: number) => string
  unit?: string
  /** Colours the value (risk cards use warning) . The Wave 12 names up, down, warn and info are accepted until 13c. */
  tone?: Tone
  /** Signed change line with an arrow icon. */
  delta?: number | null
  deltaFormat?: (n: number) => string
  /** Small line under the value, for example "95% confidence". */
  hint?: ReactNode
  /** Plain English explanation of the metric, shown in an info tip. */
  help?: string
  icon?: LucideIcon
  size?: 'md' | 'lg'
  /** Tween from the previous value to the new one over 300 ms (default on; off under reduced motion and in tests). */
  countUp?: boolean
  /** data-testid (default "stat-tile"). */
  testId?: string
  /** Also put the help text in the card's native title attribute (legacy MetricCard behaviour). */
  nativeTitle?: boolean
}

function deltaText(delta: number, fmt?: (n: number) => string): string {
  let text = fmt ? fmt(delta) : String(Math.abs(delta))
  if (text.startsWith('-')) text = MINUS + text.slice(1)
  if (delta > 0 && !text.startsWith('+')) text = `+${text}`
  else if (delta < 0 && !text.startsWith(MINUS)) text = `${MINUS}${text}`
  return text
}

/** A metric card: label, big tabular value, optional delta, hint and help tip. Flat surface, no glow. */
export function StatCard({
  label, value, format, unit, tone = 'neutral', delta, deltaFormat, hint, help, icon, size = 'md', countUp = true, testId = 'stat-tile', nativeTitle = false,
}: StatCardProps) {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : null
  const animated = useCountUp(numeric, countUp && numeric != null)
  const missing = value == null || (typeof value === 'number' && !Number.isFinite(value))
  const shown: ReactNode = missing ? MISSING : numeric != null ? (format ? format(animated ?? numeric) : String(animated ?? numeric)) : value
  const hasDelta = typeof delta === 'number' && Number.isFinite(delta)
  const deltaTone = !hasDelta ? 'text-muted' : delta > 0 ? 'text-gain' : delta < 0 ? 'text-loss' : 'text-muted'
  return (
    <div data-testid={testId} data-tone={canonTone(tone)} title={nativeTitle ? help : undefined} className="card flex min-h-24 min-w-0 flex-col gap-1">
      <div className="flex items-center gap-1 text-xs font-medium text-ink-2">
        {icon && <Icon icon={icon} size={14} className="shrink-0 text-muted" />}
        <span className="min-w-0">{label}</span>
        {help && <InfoTip text={help} />}
      </div>
      <div
        className={`num min-w-0 [overflow-wrap:break-word] ${size === 'lg' ? 'text-xl' : 'text-lg'} font-semibold ${missing ? 'text-muted' : TONE_TEXT[tone]}`}
        title={missing ? 'undefined' : undefined}
      >
        {shown}
        {!missing && unit ? <span className="ml-1 text-sm font-normal text-muted">{unit}</span> : null}
      </div>
      {hasDelta && (
        <div className={`num flex items-center gap-1 text-xs ${deltaTone}`}>
          {delta !== 0 && <Icon icon={delta > 0 ? ArrowUp : ArrowDown} size={12} />}
          {deltaText(delta, deltaFormat)}
        </div>
      )}
      {hint != null && <div className="text-xs text-muted">{hint}</div>}
    </div>
  )
}

/** The Wave 12 name. Same props, same component. Removed in 13c. */
export const StatTile = StatCard
export type StatTileProps = StatCardProps

/** A responsive row of stat cards: auto fits (min 180 px), wraps, never overflows (minmax(0,1fr)). */
export function StatGrid({ children, min = 180 }: { children: ReactNode; min?: number }) {
  return (
    <div className="grid gap-4" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${min}px), 1fr))` }}>
      {children}
    </div>
  )
}
